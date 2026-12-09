package workflow

import (
	"context"
	"testing"
)

func TestDeliverJobNotifyWithoutMail(t *testing.T) {
	store := NewMemoryStore()
	rt := New(store, nil)
	rt.usersFor = func(context.Context, string, string) ([]string, error) {
		return []string{"u1"}, nil
	}
	if err := rt.Deliver(context.Background(), "org", "role:admin", "hello", "run-1", "nudge", "normal", false); err != nil {
		t.Fatal(err)
	}
	notes, err := store.ListForUser(context.Background(), "org", "u1")
	if err != nil {
		t.Fatal(err)
	}
	if len(notes) != 1 {
		t.Fatalf("notes %+v", notes)
	}
	mail, err := store.ListMail(context.Background(), "org", "u1")
	if err != nil {
		t.Fatal(err)
	}
	if len(mail) != 0 {
		t.Fatalf("expected no mail, got %+v", mail)
	}
}

func TestDeliverJobNotifyWithMail(t *testing.T) {
	store := NewMemoryStore()
	rt := New(store, nil)
	rt.usersFor = func(context.Context, string, string) ([]string, error) {
		return []string{"u1"}, nil
	}
	if err := rt.Deliver(context.Background(), "org", "role:admin", "hello", "run-1", "nudge", "normal", true); err != nil {
		t.Fatal(err)
	}
	mail, err := store.ListMail(context.Background(), "org", "u1")
	if err != nil {
		t.Fatal(err)
	}
	if len(mail) != 1 {
		t.Fatalf("mail %+v", mail)
	}
}