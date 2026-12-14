package main

import "testing"

func TestCommandNeverServesForUnknownArguments(t *testing.T) {
	for _, c := range []struct {
		args []string
		want string
	}{
		{nil, "serve"},
		{[]string{"backup"}, "backup"},
		{[]string{"backup", "/tmp/x"}, "backup"},
		{[]string{"backup", "/tmp/x", "extra"}, ""},
		{[]string{"--help"}, "help"},
		{[]string{"-h"}, "help"},
		{[]string{"help"}, "help"},
		{[]string{"--version"}, ""},
		{[]string{"serve"}, ""},
		{[]string{""}, ""},
		{[]string{"waitlist"}, "waitlist"},
		{[]string{"waitlist", "all"}, "waitlist"},
		{[]string{"waitlist", "accept"}, ""},
		{[]string{"waitlist", "accept", "a@b.c", "d@e.f"}, "waitlist"},
		{[]string{"waitlist", "reject", "a@b.c"}, "waitlist"},
		{[]string{"waitlist", "delete", "a@b.c"}, ""},
		{[]string{"waitlist", "everyone"}, ""},
	} {
		if got := command(c.args); got != c.want {
			t.Errorf("command(%q) = %q, want %q", c.args, got, c.want)
		}
	}
}
