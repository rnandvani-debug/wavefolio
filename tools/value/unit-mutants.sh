cd "$(dirname "$0")/../.."; t(){ d=$(mktemp -d); cp -r scripts public tests config package.json netlify $d/ 2>/dev/null; python3 - "$d/$2" "$3" "$4" <<'P'
import sys
s=open(sys.argv[1]).read();assert s.count(sys.argv[2])>=1,'not found';open(sys.argv[1],'w').write(s.replace(sys.argv[2],sys.argv[3],1))
P
(cd $d; node --test tests/value.test.mjs >/dev/null 2>&1) && echo "MISSED $1" || echo "caught $1"; rm -rf $d; }
t "47 months enough" public/value/history.mjs "policy.minValid" "0.78"
t "published date ignored" public/value/history.mjs "$(grep -o 'pub <= [a-z.]*' public/value/history.mjs | head -1)" "pub <= '9999'"
