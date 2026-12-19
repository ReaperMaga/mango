import { cleanRel, GIT_OPTS, safeRef } from './git'

export type GitTool =
  | { kind: 'fetch' | 'pull' | 'history' }
  | { kind: 'switch' | 'create' | 'afterMerge'; branch: string }
  | { kind: 'commitFiles'; sha: string }
  | { kind: 'show'; sha: string; file: string }
  | { kind: 'remove'; path: string }

export function gitToolArgs(tool: GitTool): string[][] {
  const git = (...args: string[]) => ['git', ...GIT_OPTS, ...args]
  switch (tool.kind) {
    case 'history': return [git('log', '-100', '--format=%H%x09%as%x09%s')]
    case 'commitFiles': case 'show':
      if (!/^[\da-f]{40,64}$/.test(tool.sha)) throw new Error('Invalid commit')
      if (tool.kind === 'commitFiles') return [git('diff-tree', '--root', '-m', '--no-commit-id', '-r', '-z', '--name-only', tool.sha, '--')]
      return [git('show', '--first-parent', '--no-ext-diff', '--no-textconv', '--format=', tool.sha, '--', cleanRel(tool.file))]
    case 'fetch': return [git('fetch')]
    case 'pull': return [git('pull', '--ff-only')]
    case 'switch': case 'create': case 'afterMerge': {
      const branch = safeRef(tool.branch)
      if (branch.includes('@{') || branch.includes('\0')) throw new Error('Invalid branch')
      return [git('switch', ...(tool.kind === 'create' ? ['-c'] : []), branch),
        ...(tool.kind === 'afterMerge' ? [git('pull', '--ff-only')] : [])]
    }
    case 'remove': return [git('worktree', 'remove', '--', tool.path)]
  }
}

export type FileTool = { kind: 'list' | 'read' | 'media'; file: string } | { kind: 'save'; file: string; version: string; content: string }
export interface FileResult { media?: string; entries?: { name: string; folder: boolean }[]; content?: string; version?: string }

export function fileArgs(tool: FileTool) {
  const path = tool.file === '' && tool.kind === 'list' ? '.' : cleanRel(tool.file)
  return ['python3', '-I', '-c', FILES, tool.kind, path]
}

// Use directory descriptors throughout. Never follow a symlink, including after a rename of a parent.
// Pass the draft on stdin and replace only the exact regular file version the editor opened.
const FILES = String.raw`
import os, stat, sys, json, hashlib, secrets, base64
action, path = sys.argv[1:]
def check(ok, message):
    if not ok: sys.exit(message)
parts = path.split('/')
check('..' not in parts and '.git' not in parts, 'Outside the editable project')
flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
d = os.open('.', flags)
for component in parts if action == 'list' else parts[:-1]:
    d = os.open(component, flags, dir_fd=d)
if action == 'list':
    entries = []
    for name in sorted(os.listdir(d)):
        if name == '.git': continue
        mode = os.stat(name, dir_fd=d, follow_symlinks=False).st_mode
        if stat.S_ISDIR(mode) or stat.S_ISREG(mode):
            entries.append(dict(name=name,folder=stat.S_ISDIR(mode)))
    print(json.dumps(dict(entries=entries)))
    sys.exit(0)
name = parts[-1]
if action == 'media':
    f = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=d)
    with os.fdopen(f, 'rb') as stream:
        info = os.fstat(f)
        limit = 8 * 1024 * 1024
        check(stat.S_ISREG(info.st_mode) and info.st_size <= limit, 'Choose media up to 8 MiB')
        data = stream.read(limit+1)
    ext = name.rsplit('.',1)[-1].lower()
    ok = (ext in ('mp4','m4a','mov') and data[4:8] == b'ftyp' or
          ext == 'webm' and data.startswith(b'\x1aE\xdf\xa3') or
          ext == 'mp3' and (data.startswith(b'ID3') or len(data)>2 and data[0]==255 and data[1]&224==224) or
          ext == 'wav' and data.startswith(b'RIFF') and data[8:12]==b'WAVE')
    check(ok and len(data)<=limit, 'Unsupported media file')
    print(json.dumps(dict(media=base64.b64encode(data).decode())))
    sys.exit(0)
def read():
    f = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=d)
    with os.fdopen(f, 'rb') as stream:
        info = os.fstat(f)
        check(stat.S_ISREG(info.st_mode) and info.st_size <= 524288, 'Choose a text file up to 512 KiB')
        data = stream.read(524289)
    check(len(data) <= 524288 and b'\0' not in data, 'Unsupported file')
    try: content = data.decode('utf8')
    except UnicodeError: sys.exit('This file is not UTF-8 text')
    return info, dict(version=hashlib.sha256(data).hexdigest(),content=content)
info, result = read()
if action == 'save':
    draft = json.load(sys.stdin)
    data = draft['content'].encode()
    check(len(data) <= 524288 and b'\0' not in data, 'The edit exceeds the text limit')
    check(info.st_uid == os.getuid() and info.st_nlink == 1 and info.st_mode & 0o200, 'This file is read-only or shared')
    tmp = '.mango-' + secrets.token_hex(16)
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600, dir_fd=d)
    try:
        with os.fdopen(fd, 'wb') as stream:
            stream.write(data)
            stream.flush()
            os.fchmod(fd, info.st_mode & 0o777)
            os.fsync(fd)
        current, latest = read()
        check(current.st_ino == info.st_ino and latest['version'] == draft['version'], 'File changed on disk. Copy your edits before reloading.')
        os.replace(tmp, name, src_dir_fd=d, dst_dir_fd=d)
        result = dict(version=hashlib.sha256(data).hexdigest(), content=draft['content'])
    finally:
        try: os.unlink(tmp, dir_fd=d)
        except FileNotFoundError: pass
print(json.dumps(result))
`
