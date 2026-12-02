package main

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
)

const AppID = "score"
const DefaultPort = 9141

type Score struct {
	ID       int64
	Title    string
	Source   string
	Changes  map[string]int
	Revision int
	BPM      int
	Mix      json.RawMessage
}

func setup(m *http.ServeMux) error {
	_, e := db.Exec("CREATE TABLE IF NOT EXISTS scores(id INTEGER PRIMARY KEY,title TEXT NOT NULL,source TEXT NOT NULL,changes TEXT NOT NULL,revision INTEGER NOT NULL,bpm INTEGER NOT NULL,mix TEXT NOT NULL)")
	if e != nil {
		return e
	}
	api(m, "GET /api/scores", func(r *http.Request) (any, error) {
		rows, e := db.Query("SELECT id,title,revision FROM scores ORDER BY id DESC")
		if e != nil {
			return nil, e
		}
		defer rows.Close()
		out := []Score{}
		for rows.Next() {
			var s Score
			if e = rows.Scan(&s.ID, &s.Title, &s.Revision); e != nil {
				return nil, e
			}
			out = append(out, s)
		}
		return out, rows.Err()
	})
	api(m, "GET /api/scores/{id}", func(r *http.Request) (any, error) {
		var s Score
		var c, m string
		e := db.QueryRow("SELECT id,title,source,changes,revision,bpm,mix FROM scores WHERE id=?", r.PathValue("id")).Scan(&s.ID, &s.Title, &s.Source, &c, &s.Revision, &s.BPM, &m)
		if e != nil {
			return nil, e
		}
		s.Mix = json.RawMessage(m)
		return s, json.Unmarshal([]byte(c), &s.Changes)
	})
	api(m, "POST /api/scores", func(r *http.Request) (any, error) {
		var s Score
		if e := body(r, &s); e != nil {
			return nil, e
		}
		s.Title = strings.TrimSpace(s.Title)
		if s.Title == "" || len(s.Title) > 256 || len(s.Source) > 6<<20 || !strings.Contains(s.Source, ".Voice") || s.BPM < 20 || s.BPM > 240 {
			return nil, errors.New("曲名、乐谱或速度无效")
		}
		for _, v := range s.Changes {
			if v < 0 || v > 127 {
				return nil, errors.New("音高超出范围")
			}
		}
		c, e := json.Marshal(s.Changes)
		if e != nil {
			return nil, e
		}
		if len(s.Mix) == 0 {
			s.Mix = json.RawMessage("null")
		}
		var res sql.Result
		if s.ID == 0 {
			res, e = db.Exec("INSERT INTO scores(title,source,changes,revision,bpm,mix) VALUES(?,?,?,1,?,?)", s.Title, s.Source, string(c), s.BPM, string(s.Mix))
			if e == nil {
				s.ID, e = res.LastInsertId()
			}
			s.Revision = 1
		} else {
			res, e = db.Exec("UPDATE scores SET title=?,source=?,changes=?,revision=revision+1,bpm=?,mix=? WHERE id=? AND revision=?", s.Title, s.Source, string(c), s.BPM, string(s.Mix), s.ID, s.Revision)
			if e == nil {
				n, _ := res.RowsAffected()
				if n != 1 {
					return nil, errors.New("其他窗口已保存新版本，请重新载入")
				}
				s.Revision++
			}
		}
		return s, e
	})
	return nil
}
