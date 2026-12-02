package main

import (
	"database/sql"
	"embed"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	_ "github.com/mattn/go-sqlite3"
	"io"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

//go:embed web/*
var site embed.FS
var db *sql.DB

type endpoint func(*http.Request) (any, error)

func api(mux *http.ServeMux, pattern string, fn endpoint) {
	mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
		r.Body = http.MaxBytesReader(w, r.Body, 16<<20)
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		v, e := fn(r)
		if e != nil {
			w.WriteHeader(400)
			json.NewEncoder(w).Encode(map[string]string{"error": e.Error()})
			return
		}
		json.NewEncoder(w).Encode(v)
	})
}
func body(r *http.Request, v any) error {
	d := json.NewDecoder(r.Body)
	d.DisallowUnknownFields()
	if e := d.Decode(v); e != nil {
		return e
	}
	if d.Decode(&struct{}{}) != io.EOF {
		return errors.New("请求正文不完整")
	}
	return nil
}
func main() {
	port := flag.Int("port", DefaultPort, "local port")
	data := flag.String("data", "", "directory")
	flag.Parse()
	if *data == "" {
		base, e := os.UserConfigDir()
		if e != nil {
			log.Fatal(e)
		}
		*data = filepath.Join(base, "Finvoler", AppID)
	}
	if e := os.MkdirAll(*data, 0700); e != nil {
		log.Fatal(e)
	}
	var e error
	db, e = sql.Open("sqlite3", filepath.Join(*data, "studio.sqlite")+"?_journal_mode=WAL&_busy_timeout=8000&_foreign_keys=on")
	if e != nil {
		log.Fatal(e)
	}
	db.SetMaxOpenConns(1)
	defer db.Close()
	mux := http.NewServeMux()
	if e = setup(mux); e != nil {
		log.Fatal(e)
	}
	api(mux, "GET /api/identity", func(_ *http.Request) (any, error) { return AppID, nil })
	files, _ := fs.Sub(site, "web")
	mux.Handle("/", http.FileServer(http.FS(files)))
	addr := fmt.Sprintf("127.0.0.1:%d", *port)
	ln, e := net.Listen("tcp", addr)
	if e != nil {
		log.Fatal(e)
	}
	log.Printf("%s http://%s", AppID, ln.Addr())
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		host, _, _ := net.SplitHostPort(r.Host)
		if host != "127.0.0.1" && host != "localhost" {
			http.Error(w, "local access only", 403)
			return
		}
		origin := r.Header.Get("Origin")
		if r.Method != "GET" && r.Method != "HEAD" && (origin != "" && origin != "http://"+r.Host || strings.HasPrefix(r.Header.Get("Sec-Fetch-Site"), "cross")) {
			http.Error(w, "origin mismatch", 403)
			return
		}
		w.Header().Set("X-Content-Type-Options", "nosniff")
		mux.ServeHTTP(w, r)
	})
	srv := &http.Server{Handler: handler, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 60 * time.Second, WriteTimeout: 2 * time.Minute}
	log.Fatal(srv.Serve(ln))
}
