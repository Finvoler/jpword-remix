package main

import (
	"database/sql"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"testing"
)

func TestOneRevisionPerConcurrentSave(t *testing.T) {
	var e error
	db, e = sql.Open("sqlite3", filepath.Join(t.TempDir(), "archive.sqlite")+"?_busy_timeout=6000")
	if e != nil {
		t.Fatal(e)
	}
	db.SetMaxOpenConns(1)
	defer db.Close()
	m := http.NewServeMux()
	if e = setup(m); e != nil {
		t.Fatal(e)
	}
	send := func(data string) int {
		w := httptest.NewRecorder()
		m.ServeHTTP(w, httptest.NewRequest("POST", "/api/scores", strings.NewReader(data)))
		return w.Code
	}
	initial := `{"Title":"曲谱","Source":".Voice","BPM":100}`
	if send(initial) != 200 {
		t.Fatal("create")
	}
	var wg sync.WaitGroup
	codes := make(chan int, 80)
	for i := 0; i < 80; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			codes <- send(`{"ID":1,"Revision":1,"Title":"合唱","Source":".Voice","BPM":110}`)
		}()
	}
	wg.Wait()
	close(codes)
	ok := 0
	for code := range codes {
		if code == 200 {
			ok++
		} else if code != 400 {
			t.Fatal(code)
		}
	}
	if ok != 1 {
		t.Fatalf("%d concurrent writes committed", ok)
	}
}
