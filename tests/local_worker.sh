#!/bin/bash
# copy the repo worker into the local test copy, with test-only relaxations (local origin, local mock push host)
cp /home/claude/tahseen/worker/src/*.js /tmp/wk/src/
python3 - <<'PY'
p='/tmp/wk/src/index.js'; s=open(p).read()
a="const ALLOWED_ORIGINS = ['https://belalpark.github.io'];"; assert a in s
s=s.replace(a,"const ALLOWED_ORIGINS = ['https://belalpark.github.io', 'http://localhost:8123'];")
a="const PUSH_HOSTS = ["; assert a in s; s=s.replace(a,"const PUSH_HOSTS = [/^localhost$/, ")
a="if (u.protocol !== 'https:' || "; assert a in s; s=s.replace(a,"if ((u.protocol !== 'https:' && u.hostname !== 'localhost') || ")
open(p,'w').write(s)
PY
