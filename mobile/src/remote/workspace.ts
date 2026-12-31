import { RULES_FILE } from '~/slices/contract'
import { cleanRel } from './git'

export type FileTool = { kind: 'list' | 'read' | 'media'; file: string } | { kind: 'save'; file: string; version: string; content: string }
export interface FileResult { media?: string; entries?: { name: string; folder: boolean }[]; content?: string; version?: string }

export function fileArgs(tool: FileTool) {
  const path = tool.file === '' && tool.kind === 'list' ? '.' : cleanRel(tool.file)
  return ['python3', '-I', '-c', FILES, tool.kind, path]
}

/** The project's review rules (`REVIEW.md`) as they are in its folder. Null: there is no such file. `changed`: it is another one than the edit began with, so nothing was saved. */
export interface RulesFile { content: string | null; version: string | null; changed?: true }
/** Somebody else wrote it again and again. */
export const RULES_CHANGED = 'File changed on disk.'
/** What is saved in place of `version`, on standard input. */
export interface RulesSave { version: string | null; content: string }
/** The one file of a project the phone may also make. Its name is no choice of the caller's. */
export const rulesArgs = (save: boolean) => ['python3', '-I', '-c', FILES, save ? 'save-rules' : 'rules', RULES_FILE]

// Use directory descriptors throughout. Never follow a symlink, including after a rename of a parent; only the review rules may be
// one, whose file is looked up first.
// Pass the draft on stdin and replace only the exact regular file version the editor opened.
const FILES = String.raw`
import os, stat, sys, json, hashlib, secrets, base64
action, path = sys.argv[1:]
def check(ok, message):
    if not ok: sys.exit(message)
rules = action in ('rules', 'save-rules')
if rules and os.path.islink(path):
    # Where the reviews find it too: a file of the project. What starts with a dot may hold secrets, and is no place for a rule.
    path = os.path.relpath(os.path.realpath(path), os.path.realpath('.'))
    check(not path.startswith('../') and '.git' not in path.split('/') and not os.path.basename(path).startswith('.') and os.path.isfile(path), 'REVIEW.md is a link, and it leads to no file of this project. Change that on a computer.')
def text(ok):
    if ok: return
    if rules: sys.exit('REVIEW.md is not a text file, or it is too large to show here.')
    sys.exit('Choose a text file up to 512 KiB')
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
        text(stat.S_ISREG(info.st_mode) and info.st_size <= 524288)
        data = stream.read(524289)
    check(len(data) <= 524288 and b'\0' not in data, 'Unsupported file')
    try: content = data.decode('utf8')
    except UnicodeError: sys.exit('This file is not UTF-8 text')
    return info, dict(version=hashlib.sha256(data).hexdigest(),content=content)
new = False
if rules:
    try: text(stat.S_ISREG(os.stat(name, dir_fd=d, follow_symlinks=False).st_mode))
    except FileNotFoundError: new = True
info, result = (None, dict(version=None,content=None)) if new else read()
if action in ('save', 'save-rules'):
    draft = json.load(sys.stdin)
    if action == 'save-rules' and result['version'] != draft['version']:
        print(json.dumps(dict(result, changed=True)))
        sys.exit(0)
    data = draft['content'].encode()
    check(len(data) <= 524288 and b'\0' not in data, 'The edit exceeds the text limit')
    check(new or info.st_uid == os.getuid() and info.st_nlink == 1 and info.st_mode & 0o200, 'This file is read-only or shared')
    tmp = '.mango-' + secrets.token_hex(16)
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600, dir_fd=d)
    try:
        with os.fdopen(fd, 'wb') as stream:
            stream.write(data)
            stream.flush()
            os.fchmod(fd, 0o644 if new else info.st_mode & 0o777)
            os.fsync(fd)
        if new:
            # A link never takes the place of a file that was made meanwhile.
            try: os.link(tmp, name, src_dir_fd=d, dst_dir_fd=d, follow_symlinks=False)
            except FileExistsError: sys.exit('File changed on disk. Copy your edits before reloading.')
        else:
            current, latest = read()
            check(current.st_ino == info.st_ino and latest['version'] == draft['version'], 'File changed on disk. Copy your edits before reloading.')
            os.replace(tmp, name, src_dir_fd=d, dst_dir_fd=d)
        result = dict(version=hashlib.sha256(data).hexdigest(), content=draft['content'])
    finally:
        try: os.unlink(tmp, dir_fd=d)
        except FileNotFoundError: pass
print(json.dumps(result))
`
