package main

import "testing"

func TestTrustedProxies(t *testing.T) {
	for _, bad := range []string{"0.0.0.0/0", "::/0", "invalid", "10.0.5.3/24", "10.0.5.3/32,", "::ffff:10.0.5.3/128"} {
		if _, err := parseTrustedProxies(bad); err == nil {
			t.Errorf("accepted %q", bad)
		}
	}
	if p, err := parseTrustedProxies(""); err != nil || len(p) != 0 {
		t.Fatal(p, err)
	}
	if p, err := parseTrustedProxies("10.0.5.3/32, 2001:db8::/64"); err != nil || len(p) != 2 {
		t.Fatal(p, err)
	}
}
