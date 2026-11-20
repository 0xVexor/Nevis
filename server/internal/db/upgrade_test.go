package db

import (
	"database/sql"
	"path/filepath"
	"testing"

	_ "modernc.org/sqlite"
)

// A database written by a server from before `min_api` gets the column when it is opened, with its data intact.
func TestOpenAddsMinAPIToAnOlderDatabase(t *testing.T) {
	path := filepath.Join(t.TempDir(), "old.db")
	old, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := old.Exec(`CREATE TABLE vaults (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, epoch TEXT NOT NULL,
		seq INTEGER NOT NULL DEFAULT 0, compacted INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, deleted_at INTEGER);
		INSERT INTO vaults (id, user_id, name, epoch, created_at) VALUES ('v1', 'u1', 'notes', 'e', 1);`); err != nil {
		t.Fatal(err)
	}
	old.Close()

	d, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer d.Close()
	var name string
	var min int
	if err := d.QueryRow("SELECT name, min_api FROM vaults WHERE id = 'v1'").Scan(&name, &min); err != nil {
		t.Fatal(err)
	}
	if name != "notes" || min != 0 {
		t.Fatalf("got %q min_api=%d", name, min)
	}
	d.Close()
	if d, err = Open(path); err != nil { // opening twice must not fail on the existing column
		t.Fatal(err)
	}
}
