package mail

import (
	"bufio"
	"context"
	"io"
	"mime/quotedprintable"
	"net"
	"strings"
	"testing"
	"time"
)

func envOf(m map[string]string) func(string) string { return func(k string) string { return m[k] } }

func TestConfigReadsTheEnvironment(t *testing.T) {
	if s, err := Config(envOf(nil)); s != nil || err != nil {
		t.Fatalf("no SMTP_HOST must mean no sender, got %v %v", s, err)
	}
	s, err := Config(envOf(map[string]string{"SMTP_HOST": "smtp.example.com", "SMTP_FROM": "Nevis <no-reply@example.com>"}))
	if err != nil || s.Port != 587 || s.Security != StartTLS {
		t.Fatalf("defaults: %+v %v", s, err)
	}
	s, err = Config(envOf(map[string]string{"SMTP_HOST": "smtp.example.com", "SMTP_FROM": "a@example.com", "SMTP_SECURITY": "TLS"}))
	if err != nil || s.Port != 465 {
		t.Fatalf("tls: %+v %v", s, err)
	}
	for name, bad := range map[string]map[string]string{
		"no from":             {"SMTP_HOST": "h"},
		"bad from":            {"SMTP_HOST": "h", "SMTP_FROM": "not an address"},
		"bad security":        {"SMTP_HOST": "h", "SMTP_FROM": "a@b.c", "SMTP_SECURITY": "ssl"},
		"bad port":            {"SMTP_HOST": "h", "SMTP_FROM": "a@b.c", "SMTP_PORT": "99999"},
		"clear-text password": {"SMTP_HOST": "smtp.example.com", "SMTP_FROM": "a@b.c", "SMTP_SECURITY": "none", "SMTP_USERNAME": "u"},
	} {
		if _, err := Config(envOf(bad)); err == nil {
			t.Errorf("%s: no error", name)
		}
	}
}

func TestBuildMakesASafeUTF8Message(t *testing.T) {
	b, err := Build("Nevis <no-reply@example.com>", Message{To: "user@example.com", Subject: "خوش آمدید", Text: "سلام\nhttps://nevis.example/?invite=abc"}, time.Unix(0, 0))
	if err != nil {
		t.Fatal(err)
	}
	s := string(b)
	for _, want := range []string{"From: \"Nevis\" <no-reply@example.com>\r\n", "To: <user@example.com>\r\n", "Subject: =?utf-8?q?", "Content-Transfer-Encoding: quoted-printable\r\n"} {
		if !strings.Contains(s, want) {
			t.Errorf("missing %q in\n%s", want, s)
		}
	}
	body, _ := io.ReadAll(quotedprintable.NewReader(strings.NewReader(s[strings.Index(s, "\r\n\r\n")+4:])))
	if string(body) != "سلام\r\nhttps://nevis.example/?invite=abc" {
		t.Errorf("body %q", body)
	}
	if _, err := Build("a@example.com", Message{To: "x@example.com\r\nBcc: y@example.com", Subject: "s"}, time.Now()); err == nil {
		t.Error("a header injection must be refused")
	}
}

// A tiny SMTP server: enough of the protocol for net/smtp without TLS on localhost.
func fakeSMTP(t *testing.T) (port string, got chan string) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { ln.Close() })
	got = make(chan string, 1)
	go func() {
		c, err := ln.Accept()
		if err != nil {
			return
		}
		defer c.Close()
		r := bufio.NewReader(c)
		say := func(s string) { io.WriteString(c, s+"\r\n") }
		say("220 fake ready")
		var data strings.Builder
		for {
			line, err := r.ReadString('\n')
			if err != nil {
				return
			}
			cmd := strings.ToUpper(strings.TrimSpace(line))
			switch {
			case strings.HasPrefix(cmd, "EHLO"):
				say("250-fake\r\n250 AUTH PLAIN")
			case strings.HasPrefix(cmd, "AUTH"), strings.HasPrefix(cmd, "MAIL"), strings.HasPrefix(cmd, "RCPT"):
				if strings.HasPrefix(cmd, "AUTH") {
					say("235 ok")
				} else {
					data.WriteString(strings.TrimSpace(line) + "\n")
					say("250 ok")
				}
			case cmd == "DATA":
				say("354 go")
				for {
					l, err := r.ReadString('\n')
					if err != nil {
						return
					}
					if l == ".\r\n" {
						break
					}
					data.WriteString(l)
				}
				say("250 queued")
			case cmd == "QUIT":
				say("221 bye")
				got <- data.String()
				return
			default:
				say("500 what")
			}
		}
	}()
	_, port, _ = net.SplitHostPort(ln.Addr().String())
	return port, got
}

func TestSendTalksSMTP(t *testing.T) {
	port, got := fakeSMTP(t)
	s, err := Config(envOf(map[string]string{"SMTP_HOST": "127.0.0.1", "SMTP_PORT": port, "SMTP_SECURITY": "none", "SMTP_USERNAME": "u", "SMTP_PASSWORD": "p", "SMTP_FROM": "Nevis <no-reply@example.com>"}))
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Send(context.Background(), Message{To: "user@example.com", Subject: "Hi", Text: "Hello"}); err != nil {
		t.Fatal(err)
	}
	select {
	case d := <-got:
		for _, want := range []string{"MAIL FROM:<no-reply@example.com>", "RCPT TO:<user@example.com>", "Subject: Hi", "Hello"} {
			if !strings.Contains(d, want) {
				t.Errorf("missing %q in\n%s", want, d)
			}
		}
	case <-time.After(5 * time.Second):
		t.Fatal("no message")
	}
}

func TestStartTLSIsRequiredWhenAsked(t *testing.T) {
	port, _ := fakeSMTP(t)
	s, _ := Config(envOf(map[string]string{"SMTP_HOST": "127.0.0.1", "SMTP_PORT": port, "SMTP_FROM": "a@example.com"}))
	err := s.Send(context.Background(), Message{To: "user@example.com", Subject: "Hi", Text: "Hello"})
	if err == nil || !strings.Contains(err.Error(), "STARTTLS") {
		t.Fatalf("want a STARTTLS error, got %v", err)
	}
}

func TestBuildWithHTMLIsMultipartAlternative(t *testing.T) {
	b, err := Build("a@example.com", Message{To: "u@example.com", Subject: "s", Text: "plain", HTML: `<p dir="rtl">سلام</p>`}, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	s := string(b)
	for _, want := range []string{"Content-Type: multipart/alternative; boundary=\"nevis-", "Content-Type: text/plain; charset=\"utf-8\"", "Content-Type: text/html; charset=\"utf-8\""} {
		if !strings.Contains(s, want) {
			t.Errorf("missing %q", want)
		}
	}
	if strings.Index(s, "text/plain;") > strings.Index(s, "text/html;") {
		t.Error("HTML must be the last (preferred) part")
	}
	if !strings.HasSuffix(strings.TrimRight(s, "\r\n"), "--") {
		t.Error("no closing boundary")
	}
}
