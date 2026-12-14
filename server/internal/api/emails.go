package api

import (
	"bytes"
	"fmt"
	"html/template"
	"net/url"
	"strings"

	nmail "github.com/nevis-app/nevis/server/internal/mail"
)

// The e-mails the server sends. Each one has a plain-text part and an HTML part. Persian comes first and reads right to
// left; English follows, left to right. The HTML uses tables and inline styles only, because many mail apps (Gmail,
// Outlook) remove <style> blocks and modern layout.

type mailCopy struct {
	SubjectFA, SubjectEN string
	TitleFA, TitleEN     string
	BodyFA, BodyEN       string // one paragraph each; {name} is the user name
	ButtonFA, ButtonEN   string
	NoteFA, NoteEN       string // the small line under the button
}

var mailCopies = map[string]mailCopy{
	"invite": {
		SubjectFA: "حساب Nevis شما آماده است", SubjectEN: "Your Nevis account is ready",
		TitleFA: "نوبت شما رسید", TitleEN: "You are off the waitlist",
		BodyFA:   "حساب شما در Nevis آماده است. برای انتخاب نام کاربری و گذرواژه، دکمهٔ زیر را بزنید.",
		BodyEN:   "Your Nevis account is ready. Click the button to choose a user name and a password.",
		ButtonFA: "ساخت حساب", ButtonEN: "Create my account",
		NoteFA: "این پیوند یک بار و تا ۷ روز کار می‌کند.", NoteEN: "The link works once and for 7 days.",
	},
	"verify": {
		SubjectFA: "تأیید ایمیل در Nevis", SubjectEN: "Confirm your e-mail for Nevis",
		TitleFA: "ایمیل خود را تأیید کنید", TitleEN: "Confirm your e-mail",
		BodyFA:   "برای تأیید این نشانی برای حساب Nevis خود، دکمهٔ زیر را بزنید. پس از تأیید می‌توانید با ایمیل وارد شوید و گذرواژهٔ فراموش‌شده را بازنشانی کنید.",
		BodyEN:   "Click the button to confirm this address for your Nevis account. Then you can sign in with it and reset a forgotten password.",
		ButtonFA: "تأیید ایمیل", ButtonEN: "Confirm e-mail",
		NoteFA: "این پیوند یک بار و تا ۴۸ ساعت کار می‌کند. اگر شما این را نخواسته‌اید، این ایمیل را نادیده بگیرید.",
		NoteEN: "The link works once and for 48 hours. If you did not ask for this, ignore this e-mail.",
	},
	"reset": {
		SubjectFA: "بازنشانی گذرواژهٔ Nevis", SubjectEN: "Reset your Nevis password",
		TitleFA: "گذرواژهٔ تازه", TitleEN: "Choose a new password",
		BodyFA:   "{name} عزیز، برای انتخاب گذرواژهٔ تازه دکمهٔ زیر را بزنید. پس از تغییر، همهٔ دستگاه‌های شما از حساب خارج می‌شوند.",
		BodyEN:   "Hello {name}, click the button to choose a new password. After the change, all your devices are signed out.",
		ButtonFA: "انتخاب گذرواژهٔ تازه", ButtonEN: "Choose a new password",
		NoteFA: "این پیوند یک بار و تا ۳۰ دقیقه کار می‌کند. اگر شما این را نخواسته‌اید، این ایمیل را نادیده بگیرید؛ گذرواژهٔ شما تغییر نمی‌کند.",
		NoteEN: "The link works once and for 30 minutes. If you did not ask for this, ignore this e-mail: your password stays the same.",
	},
}

var mailHTML = template.Must(template.New("mail").Parse(`<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>{{.C.SubjectFA}}</title>
</head>
<body style="margin:0;padding:0;background:#f4f5f2;">
<div style="display:none;max-height:0;overflow:hidden;">{{.BodyFA}}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f5f2;">
<tr><td align="center" style="padding:32px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;background:#ffffff;border-radius:16px;border:1px solid #e4e7e2;">
<tr><td style="padding:28px 32px 0 32px;font-family:Vazirmatn,Tahoma,'Segoe UI',Arial,sans-serif;font-size:18px;font-weight:700;color:#1d7a6e;" dir="ltr" align="left">Nevis.</td></tr>

<tr><td dir="rtl" align="right" style="padding:20px 32px 8px 32px;font-family:Vazirmatn,Tahoma,'Segoe UI',Arial,sans-serif;text-align:right;direction:rtl;">
<h1 style="margin:0 0 12px 0;font-size:22px;line-height:1.5;color:#1f2421;font-weight:700;">{{.C.TitleFA}}</h1>
<p style="margin:0 0 20px 0;font-size:15px;line-height:1.9;color:#3b423e;">{{.BodyFA}}</p>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="right"><tr><td style="border-radius:10px;background:#1d7a6e;">
<a href="{{.Link}}" style="display:inline-block;padding:12px 24px;font-family:Vazirmatn,Tahoma,Arial,sans-serif;font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:10px;">{{.C.ButtonFA}}</a>
</td></tr></table>
<p style="clear:both;margin:0;padding-top:16px;font-size:13px;line-height:1.8;color:#6b736e;">{{.C.NoteFA}}</p>
</td></tr>

<tr><td style="padding:16px 32px;"><div style="border-top:1px solid #e4e7e2;height:1px;line-height:1px;font-size:1px;">&nbsp;</div></td></tr>

<tr><td dir="ltr" align="left" style="padding:0 32px 8px 32px;font-family:'Segoe UI',Helvetica,Arial,sans-serif;text-align:left;direction:ltr;">
<h2 style="margin:0 0 10px 0;font-size:18px;line-height:1.4;color:#1f2421;font-weight:700;">{{.C.TitleEN}}</h2>
<p style="margin:0 0 16px 0;font-size:14px;line-height:1.7;color:#3b423e;">{{.BodyEN}}</p>
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-radius:10px;border:1px solid #1d7a6e;">
<a href="{{.Link}}" style="display:inline-block;padding:10px 20px;font-family:'Segoe UI',Helvetica,Arial,sans-serif;font-size:14px;font-weight:600;color:#1d7a6e;text-decoration:none;border-radius:10px;">{{.C.ButtonEN}}</a>
</td></tr></table>
<p style="margin:0;padding-top:14px;font-size:12px;line-height:1.6;color:#6b736e;">{{.C.NoteEN}}</p>
</td></tr>

<tr><td style="padding:20px 32px 28px 32px;font-family:'Segoe UI',Helvetica,Arial,sans-serif;font-size:12px;line-height:1.6;color:#8a918c;" dir="ltr" align="left">
<span dir="rtl" style="display:block;text-align:right;font-family:Vazirmatn,Tahoma,Arial,sans-serif;">اگر دکمه کار نمی‌کند، این پیوند را در مرورگر باز کنید:</span>
If the button does not work, open this link in your browser:<br>
<a href="{{.Link}}" style="color:#1d7a6e;word-break:break-all;">{{.Link}}</a>
</td></tr>
</table>
<p style="margin:16px 0 0 0;font-family:'Segoe UI',Helvetica,Arial,sans-serif;font-size:11px;color:#a0a69f;">Nevis · {{.Site}}</p>
</td></tr>
</table>
</body>
</html>
`))

// composeMail builds the e-mail of one kind ("invite", "verify" or "reset") with its one-time link.
func composeMail(kind, to, link, username string) (nmail.Message, error) {
	c, ok := mailCopies[kind]
	if !ok {
		return nmail.Message{}, fmt.Errorf("no e-mail named %q", kind)
	}
	fa := strings.ReplaceAll(c.BodyFA, "{name}", username)
	en := strings.ReplaceAll(c.BodyEN, "{name}", username)
	var html bytes.Buffer
	if err := mailHTML.Execute(&html, map[string]any{"C": c, "BodyFA": fa, "BodyEN": en, "Link": template.URL(link), "Site": site(link)}); err != nil {
		return nmail.Message{}, err
	}
	text := fmt.Sprintf("%s\n\n%s\n\n%s\n\n%s\n\n----\n\n%s\n\n%s\n\n%s\n\n%s\n", c.TitleFA, fa, link, c.NoteFA, c.TitleEN, en, link, c.NoteEN)
	return nmail.Message{To: to, Subject: c.SubjectFA + " · " + c.SubjectEN, Text: text, HTML: html.String()}, nil
}

func site(link string) string {
	if u, err := url.Parse(link); err == nil && u.Host != "" {
		return u.Host
	}
	return ""
}
