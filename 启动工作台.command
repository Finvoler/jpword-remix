#!/bin/zsh
set -eu
cd "${0:A:h}/workbench"
app=score
port=9141
url="http://127.0.0.1:$port"
log_file="${TMPDIR:-/tmp}/finvoler-$app.log"
expected=$(printf '"%s"' "$app")
identity() {
  curl --noproxy '*' -fsS --max-time 1 "$url/api/identity" 2>/dev/null || true
}
seen=$(identity)
if [[ "$seen" == "$expected" ]]; then
  open "$url"
  exit 0
fi
if [[ -n "$seen" ]] || lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
  print -u2 "本地端口 $port 已有服务，未能确认 $app 的身份。"
  exit 1
fi

if ! command -v go >/dev/null 2>&1; then
  print -u2 '首次运行及增量构建需要 Go 1.24+ 和 Xcode Command Line Tools。详见 README。'
  exit 1
fi
mkdir -p .build
go build -trimpath -o .build/cantabile .
nohup ./.build/cantabile >"$log_file" 2>&1 </dev/null &
worker=$!
for attempt in {1..60}; do
  seen=$(identity)
  if [[ "$seen" == "$expected" ]]; then
    open "$url"
    exit 0
  fi
  if [[ -n "$seen" ]] || ! kill -0 "$worker" 2>/dev/null; then
    break
  fi
  sleep .15
done
kill "$worker" 2>/dev/null || true
print -u2 "$app 未能在端口 $port 启动并返回正确身份，请查看 $log_file"
exit 1
