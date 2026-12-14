// Package mail sends the server's e-mail: the waitlist invitation, the address check and the password reset link.
//
// The server never needs e-mail to work. When SMTP_HOST is empty, the Log sender writes each message to the log
// instead (the full text only in development mode, because the text holds one-time links).
package mail

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/tls"
	"encoding/hex"
	"errors"
	"fmt"
	"log/slog"
	"mime"
	"mime/quotedprintable"
	"net"
	"net/mail"
	"net/smtp"
	"strconv"
	"strings"
	"time"
)

// Message is one e-mail to one address. Text is always sent; HTML, when set, is sent next to it (multipart/alternative),
// so a mail app without HTML still shows the text.
type Message struct {
	To      string
	Subject string
	Text    string
	HTML    string
}

// Sender delivers a message. Send must return when ctx ends.
type Sender interface {
	Send(ctx context.Context, m Message) error
	// Enabled is true when messages really leave the server.
	Enabled() bool
}

// Security is how the connection to the SMTP server is protected.
const (
	StartTLS = "starttls" // plain connection, then STARTTLS (port 587); the server must offer STARTTLS
	TLS      = "tls"      // TLS from the first byte (port 465)
	None     = "none"     // no encryption: only for a relay on the same host or a local test server
)

// SMTP sends through an SMTP server.
type SMTP struct {
	Host     string
	Port     int
	Username string // empty = no AUTH
	Password string
	From     string // "Nevis <no-reply@example.com>" or "no-reply@example.com"
	Security string // StartTLS, TLS or None
	Timeout  time.Duration
}

// Config reads the SMTP settings. getenv is os.Getenv in the server. It returns (nil, nil) when SMTP_HOST is empty.
//
//	SMTP_HOST, SMTP_PORT (default 587, or 465 for tls), SMTP_USERNAME, SMTP_PASSWORD,
//	SMTP_FROM (required), SMTP_SECURITY (starttls | tls | none, default starttls)
func Config(getenv func(string) string) (*SMTP, error) {
	host := strings.TrimSpace(getenv("SMTP_HOST"))
	if host == "" {
		return nil, nil
	}
	s := &SMTP{Host: host, Username: getenv("SMTP_USERNAME"), Password: getenv("SMTP_PASSWORD"), From: strings.TrimSpace(getenv("SMTP_FROM")), Timeout: 30 * time.Second}
	s.Security = strings.ToLower(strings.TrimSpace(getenv("SMTP_SECURITY")))
	if s.Security == "" {
		s.Security = StartTLS
	}
	switch s.Security {
	case StartTLS:
		s.Port = 587
	case TLS:
		s.Port = 465
	case None:
		s.Port = 25
	default:
		return nil, fmt.Errorf("SMTP_SECURITY must be starttls, tls or none, not %q", s.Security)
	}
	if p := strings.TrimSpace(getenv("SMTP_PORT")); p != "" {
		n, err := strconv.Atoi(p)
		if err != nil || n <= 0 || n > 65535 {
			return nil, fmt.Errorf("SMTP_PORT %q is not a port number", p)
		}
		s.Port = n
	}
	if s.From == "" {
		return nil, errors.New("SMTP_FROM is required when SMTP_HOST is set")
	}
	if _, err := mail.ParseAddress(s.From); err != nil {
		return nil, fmt.Errorf("SMTP_FROM %q is not an e-mail address: %w", s.From, err)
	}
	if s.Security == None && s.Username != "" && !isLocal(host) {
		return nil, errors.New("SMTP_SECURITY=none with a password is allowed only for localhost: the password would travel in clear text")
	}
	return s, nil
}

func isLocal(host string) bool {
	if host == "localhost" {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

func (s *SMTP) Enabled() bool { return true }

// Send opens one connection per message. The volume is small (invitations and resets), so a pool is not needed.
func (s *SMTP) Send(ctx context.Context, m Message) error {
	from, err := mail.ParseAddress(s.From)
	if err != nil {
		return err
	}
	body, err := Build(s.From, m, time.Now())
	if err != nil {
		return err
	}
	timeout := s.Timeout
	if timeout == 0 {
		timeout = 30 * time.Second
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	addr := net.JoinHostPort(s.Host, strconv.Itoa(s.Port))
	d := &net.Dialer{}
	var conn net.Conn
	if s.Security == TLS {
		conn, err = (&tls.Dialer{NetDialer: d, Config: &tls.Config{ServerName: s.Host, MinVersion: tls.VersionTLS12}}).DialContext(ctx, "tcp", addr)
	} else {
		conn, err = d.DialContext(ctx, "tcp", addr)
	}
	if err != nil {
		return fmt.Errorf("smtp dial %s: %w", addr, err)
	}
	if dl, ok := ctx.Deadline(); ok {
		_ = conn.SetDeadline(dl)
	}
	c, err := smtp.NewClient(conn, s.Host)
	if err != nil {
		conn.Close()
		return fmt.Errorf("smtp hello: %w", err)
	}
	defer c.Close()
	if s.Security == StartTLS {
		if ok, _ := c.Extension("STARTTLS"); !ok {
			return errors.New("smtp: the server does not offer STARTTLS (set SMTP_SECURITY=tls for port 465)")
		}
		if err := c.StartTLS(&tls.Config{ServerName: s.Host, MinVersion: tls.VersionTLS12}); err != nil {
			return fmt.Errorf("smtp starttls: %w", err)
		}
	}
	if s.Username != "" {
		// PlainAuth refuses to send the password over a connection without TLS, except to localhost.
		if err := c.Auth(smtp.PlainAuth("", s.Username, s.Password, s.Host)); err != nil {
			return fmt.Errorf("smtp auth: %w", err)
		}
	}
	if err := c.Mail(from.Address); err != nil {
		return fmt.Errorf("smtp MAIL FROM: %w", err)
	}
	if err := c.Rcpt(m.To); err != nil {
		return fmt.Errorf("smtp RCPT TO: %w", err)
	}
	w, err := c.Data()
	if err != nil {
		return fmt.Errorf("smtp DATA: %w", err)
	}
	if _, err := w.Write(body); err != nil {
		return fmt.Errorf("smtp write: %w", err)
	}
	if err := w.Close(); err != nil {
		return fmt.Errorf("smtp end of data: %w", err)
	}
	return c.Quit()
}

// Build makes the RFC 5322 text of a message: UTF-8, quoted-printable, CRLF line ends.
func Build(from string, m Message, now time.Time) ([]byte, error) {
	if strings.ContainsAny(m.To+m.Subject+from, "\r\n") {
		return nil, errors.New("mail: a header has a line break")
	}
	to, err := mail.ParseAddress(m.To)
	if err != nil {
		return nil, fmt.Errorf("mail: bad recipient: %w", err)
	}
	f, err := mail.ParseAddress(from)
	if err != nil {
		return nil, fmt.Errorf("mail: bad sender: %w", err)
	}
	id := make([]byte, 12)
	_, _ = rand.Read(id)
	domain := f.Address[strings.LastIndexByte(f.Address, '@')+1:]
	var b bytes.Buffer
	h := func(k, v string) { b.WriteString(k + ": " + v + "\r\n") }
	h("From", f.String())
	h("To", to.String())
	h("Subject", mime.QEncoding.Encode("utf-8", m.Subject))
	h("Date", now.Format(time.RFC1123Z))
	h("Message-ID", "<"+hex.EncodeToString(id)+"@"+domain+">")
	h("MIME-Version", "1.0")
	h("Auto-Submitted", "auto-generated")
	if m.HTML == "" {
		h("Content-Type", `text/plain; charset="utf-8"`)
		h("Content-Transfer-Encoding", "quoted-printable")
		b.WriteString("\r\n")
		if err := writeQP(&b, m.Text); err != nil {
			return nil, err
		}
		return b.Bytes(), nil
	}
	boundary := "nevis-" + hex.EncodeToString(id)
	h("Content-Type", `multipart/alternative; boundary="`+boundary+`"`)
	b.WriteString("\r\n")
	for _, part := range []struct{ kind, body string }{{"text/plain", m.Text}, {"text/html", m.HTML}} { // the last part is the preferred one
		b.WriteString("--" + boundary + "\r\n")
		b.WriteString(`Content-Type: ` + part.kind + `; charset="utf-8"` + "\r\n")
		b.WriteString("Content-Transfer-Encoding: quoted-printable\r\n\r\n")
		if err := writeQP(&b, part.body); err != nil {
			return nil, err
		}
		b.WriteString("\r\n")
	}
	b.WriteString("--" + boundary + "--\r\n")
	return b.Bytes(), nil
}

func writeQP(b *bytes.Buffer, text string) error {
	qp := quotedprintable.NewWriter(b)
	text = strings.ReplaceAll(strings.ReplaceAll(text, "\r\n", "\n"), "\n", "\r\n")
	if _, err := qp.Write([]byte(text)); err != nil {
		return err
	}
	return qp.Close()
}

// Log is the sender when SMTP is not set up. ShowText writes the whole message (development only: it holds one-time links).
type Log struct {
	L        *slog.Logger
	ShowText bool
}

func (l Log) Enabled() bool { return false }

func (l Log) Send(_ context.Context, m Message) error {
	if l.ShowText {
		l.L.Info("mail (SMTP is not set up, so it is only logged)", "to", m.To, "subject", m.Subject, "text", m.Text)
	} else {
		l.L.Warn("mail not sent: SMTP is not set up", "to", m.To, "subject", m.Subject)
	}
	return nil
}
