package api

import (
	"net/http/httptest"
	"net/netip"
	"testing"
)

func TestClientIP(t *testing.T) {
	s := Server{Config: Config{TrustedProxies: []netip.Prefix{netip.MustParsePrefix("10.0.5.3/32"), netip.MustParsePrefix("2001:db8::/64")}}}
	for _, tc := range []struct{ peer, header, want string }{
		{"10.0.5.3:123", "192.0.2.1, 198.51.100.1", "198.51.100.1"},
		{"10.0.5.3:123", "198.51.100.2", "198.51.100.2"},
		{"10.0.5.4:123", "198.51.100.2", "10.0.5.4"},
		{"[::ffff:10.0.5.3]:123", "::ffff:192.0.2.1", "192.0.2.1"},
		{"[2001:db8::1]:123", "2001:db8:1::01", "2001:db8:1::1"},
		{"10.0.5.3:123", "192.0.2.1,", "10.0.5.3"},
		{"10.0.5.3:123", "bad", "10.0.5.3"},
		{"10.0.5.3:123", "fe80::1%fake", "10.0.5.3"},
		{"10.0.5.3:123", "", "10.0.5.3"},
	} {
		r := httptest.NewRequest("GET", "/", nil)
		r.RemoteAddr = tc.peer
		if tc.header != "" {
			r.Header.Add("X-Forwarded-For", "192.0.2.99")
			r.Header.Add("X-Forwarded-For", tc.header)
		}
		if got := s.clientIP(r); got != tc.want {
			t.Errorf("%+v got %s", tc, got)
		}
		if got := (&Server{}).clientIP(r); got == "198.51.100.2" {
			t.Fatal("trusted forwarding by default")
		}
	}
}

func TestSignupClientIsolation(t *testing.T) {
	for _, trusted := range []bool{false, true} {
		m := newM4(t, func(c *Config) {
			c.SignupsPerHour = 1
			if trusted {
				c.TrustedProxies = []netip.Prefix{netip.MustParsePrefix("127.0.0.1/32")}
			}
		})
		signup := func(header string) int {
			return m.do(t, "POST", "/v1/auth/signup", map[string]string{"username": "x"}, map[string]string{"X-Forwarded-For": header}).code
		}
		if signup("192.0.2.1") != 400 || signup("192.0.2.88, 192.0.2.1") != 429 {
			t.Fatal("the same client must remain limited")
		}
		want := 429
		if trusted {
			want = 400
		}
		if got := signup("192.0.2.2"); got != want {
			t.Errorf("trusted=%v got %d want %d", trusted, got, want)
		}
	}
}
