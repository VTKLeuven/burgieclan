import json
f='/Users/d1ff1cult/.claude/projects/-Users-d1ff1cult-Local-vtk-app/8def1bcb-780f-4493-b448-420e2439ee8f.jsonl'
cmds=[]
for line in open(f):
    try: o=json.loads(line)
    except: continue
    m=o.get('message',{})
    if not isinstance(m,dict): continue
    for c in m.get('content',[]) if isinstance(m.get('content'),list) else []:
        if c.get('type')=='tool_use' and c.get('name')=='Bash':
            cmd=c['input'].get('command','')
            if 'burgieclan/frontend/src/components/blokken' in cmd and "p='Exams.tsx'" in cmd: cmds.append(('a',cmd))
            if "Read on the first render" in cmd: cmds.append(('b',cmd))
print([k for k,_ in cmds])
for k,cmd in cmds:
    i=cmd.index("python3 - <<'EOF'\n")+len("python3 - <<'EOF'\n"); j=cmd.index("\nEOF",i)
    open('burg_'+k+'.py','w').write(cmd[i:j])