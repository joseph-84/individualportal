# Individual Portal

개인 업무·반복 작업을 한 곳에서 관리하는 개인용 내부 포털입니다. 관리자 1명이 전체를 쓰고, 필요하면 Google 계정 사용자를 등록해 페이지별로 권한을 줄 수 있습니다. 할일/캘린더, 서버 폴더 파일 브라우저(마크다운/HTML 리치 텍스트 편집 포함), 메모, 화이트리스트 기반 자동화 스크립트(cron 스케줄 포함) 실행, 이메일 OTP 기반 파일 공유, 감사 로그, Google Calendar 등 외부 서비스 연동, MCP 연동을 제공합니다.

## 기술 스택

- **Next.js 16** (App Router, React 19, TypeScript)
- **PostgreSQL + Prisma 6** (ORM)
- 자체 인증: JWT 세션 쿠키(`jose`) + `bcryptjs` 비밀번호 해시 + Google 로그인(OpenID Connect) (NextAuth 등 외부 인증 라이브러리 미사용)
- `instrumentation.ts`의 in-process cron 스케줄러 — 별도 워커/큐 없이 앱 프로세스 안에서 30초마다 등록된 스크립트의 cron을 확인해 실행
- `nodemailer` (Gmail SMTP) — 파일 공유 OTP 이메일 발송
- `@modelcontextprotocol/sdk` — MCP 서버 (Streamable HTTP)
- `marked` + `sanitize-html` — 파일 브라우저의 마크다운/HTML 문서 렌더링
- `@tiptap/*` v3 — 파일 브라우저 문서/메모의 리치 텍스트 편집(`@tiptap/markdown`으로 `.md` 왕복, `@tiptap/suggestion`으로 `/` 슬래시 메뉴)
- Docker / Docker Compose 배포

## 계정 모델

| | 관리자(admin) | 일반 사용자(member) |
|---|---|---|
| 로그인 | 이메일 + 비밀번호, `/account`에서 연결한 Google 계정 | Google 로그인 |
| 권한 | 모든 페이지 | 관리자가 페이지마다 정한 권한(없음/읽기/읽기·쓰기, 기본값 없음) |
| 추가 방법 | `prisma/seed.ts` | `/admin/users`에서 이메일 등록 |

- 등록하지 않은 Google 계정은 로그인할 수 없습니다(자동 가입 없음). 첫 로그인 때 Google 고유 ID를 계정에 고정하고, 이후에는 이메일이 아니라 그 ID로 확인합니다.
- 관리자 계정은 이메일이 같아도 Google 계정에 자동으로 연결되지 않습니다. 로그인한 상태에서 비밀번호를 한 번 더 입력해 직접 연결하며, 연결한 뒤에도 비밀번호 로그인은 유지됩니다.
- **할일·메모·즐겨찾기는 사용자별로 분리**되어 관리자 화면에도 다른 사용자의 데이터가 나오지 않습니다. 파일과 감사 로그는 권한이 있는 모든 사용자가 같은 내용을 봅니다.
- 자동화·코드 에디터·설정·사용자 관리·MCP는 **관리자 전용**입니다(자동화와 에디터는 서버에서 코드를 실행할 수 있어 관리자 권한과 같습니다).
- 권한 변경과 비활성화는 다음 요청부터 바로 적용됩니다. 새 페이지는 `lib/permissions.ts`의 `GRANTABLE_PAGES`에 넣기 전까지 관리자 전용입니다.

### Google 로그인 설정

1. [Google Calendar 연동](#google-calendar-연동-읽기-전용)과 같은 OAuth 클라이언트를 씁니다. 없으면 그 절차대로 만듭니다(로그인만 쓸 때는 Calendar API 사용 설정이 필요 없습니다).
2. 클라이언트의 **Authorized redirect URIs**에 `https://<도메인>/api/auth/google/callback`을 추가합니다.
3. `.env`에 `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`을 설정합니다.
4. 동의 화면이 테스트 모드라면 로그인할 사용자를 Google Cloud의 Test users에도 추가합니다.

## 데이터 암호화

| | 기본(서버 키) | 🔒 Private |
|---|---|---|
| 대상 | 할일·메모·즐겨찾기의 글 내용, Google Calendar·Drive 토큰 전부 | 할일·메모·즐겨찾기·문서(.md/.html) 중 체크한 항목 |
| 암호화 위치 | 서버(`DATA_ENCRYPTION_KEY`에서 사용자별 키를 만들어 AES-256-GCM) | 브라우저(암호문구로 보호한 키, AES-256-GCM) |
| DB·백업 파일만 가진 사람 | 볼 수 없음 | 볼 수 없음 |
| 서버 관리자 | 볼 수 있음(키가 서버에 있음) | 볼 수 없음 |
| 상단 검색·MCP | 사용 가능 | 제외 ("🔒 비공개 항목"으로만 표시) |

- Private를 처음 쓸 때 암호문구(12자 이상)를 정하고 **복구 키**를 한 번 보여 줍니다. 이후 기기마다 한 번만 입력하면 되고, 로그아웃하거나 `/account`에서 "이 기기 잠그기"를 누르면 다시 잠깁니다. **암호문구와 복구 키를 모두 잃으면 아무도 복구할 수 없습니다.**
- Private 문서는 만든 사람만 열 수 있고 공유할 수 없습니다. 기존 문서를 Private로 바꾸면 그 문서의 공유 링크는 모두 취소됩니다.
- **암호화하지 않는 것**: 일반 파일의 내용, 파일 이름, 날짜·상태·순서·색상·위치 같은 부가 정보, 항목의 개수. Private로 바꾸기 전에 만든 백업이나 파일 사본에는 이전 내용이 남습니다.
- **한계**: Private 화면의 코드도 이 서버가 내려보냅니다. 서버 관리자가 코드를 바꿔 배포하면 그 뒤에 입력하는 암호문구를 가로챌 수 있습니다. 저장된 데이터를 들여다보는 것은 막지만, 악의적으로 바뀐 서버까지 막지는 못합니다.
- 암호화 전에 저장된 데이터는 서버가 시작할 때 자동으로 암호화됩니다. 이 변환은 되돌릴 수 없으므로 **먼저 DB를 백업**하세요. 키가 없거나 기존 데이터와 맞지 않으면 변환하지 않고 `[encryption]` 오류를 로그에 남깁니다.
- 암호화된 필드(`lib/data-crypto.ts`의 `ENCRYPTED_FIELDS`)로는 DB에서 검색·정렬할 수 없습니다. 읽어 온 뒤 코드에서 거르세요.

## 핵심 기능

| 페이지 | 설명 |
|---|---|
| 대시보드 | 미완료 할일, 최근 자동화 실행, 최근 파일 변경 요약 |
| 할일 · 일정 | 계층 구조(하위 할일 — 리스트·칸반 모두 진행률 바 표시, 칸반 카드는 지라 스타일 체크리스트도 함께 표시, 칸반에서도 하위 할일 생성 가능; 모든 하위 할일이 완료되면 상위 할일도 자동으로 완료 처리, 필요하면 다시 수동으로 되돌릴 수 있음), **상태 순환 배지**(리스트·칸반 체크리스트에서 클릭 시 할 일 → 진행중 → 완료 → 할 일 순으로 전환), **리치 텍스트 설명**(굵게/기울임/불렛·번호 목록/체크박스, Tiptap 기반 — 체크박스는 리스트·칸반 화면에서도 편집 모드 없이 바로 체크 가능), 수정, **드래그 앤 드롭으로 순서 변경**(⠿ 손잡이를 잡았을 때만 동작 — 텍스트 영역은 그대로 선택/복사 가능), 리스트/**칸반**/캘린더 뷰, **태그·프로젝트·기간별 필터** + **제목 텍스트 검색**(이전 티켓 찾기 용도, 하위 할일 제목까지 검색), 리스트 뷰에는 "숨겨진 항목 보기" 필터도 추가. 완료된 지 2주가 지난 할일은 칸반에서 항상 숨겨지고 리스트에서도 기본적으로 숨겨짐(해당 필터 또는 검색 중일 때 다시 볼 수 있음), 마지막으로 본 뷰 기억(브라우저 단위), 연동된 Google Calendar 일정 표시(읽기 전용) |
| 파일 브라우저 | `SYNC_FOLDER_PATH` 실제 서버 폴더를 **파일탐색기 스타일 트리**(폴더뿐 아니라 파일도 같은 트리에 표시, 하위 폴더 지연 로딩)로 조회/**드래그 앤 드롭 업로드**(다중 파일)/**드래그 앤 드롭으로 트리 내 이동**/다운로드/폴더 생성/삭제/이름변경/이동·복사/새 문서 생성(.md·.html). `.md`/`.html` 파일은 열면 바로 편집 가능한 Tiptap 기반 **GUI 위지위그 리치 에디터**(제목/서식/목록/체크박스/인용/코드/링크/이미지/표/정렬, `.md`도 표 포함 전부 마크다운으로 왕복 저장 — SVG 등 완전 자유 형식 HTML은 범위 밖) — `/`를 입력하면 제목/목록/체크박스/인용/코드블록/구분선/표를 바로 삽입하는 **슬래시 메뉴**가 뜨고, `# `·`- `·`1. `·`> `·`[] ` 같은 노션식 입력 규칙도 그대로 동작한다. 체크박스가 있는 문서는 툴바에 **"☐ 모두 해제"** 버튼이 나타나 항목은 유지한 채 체크만 한 번에 해제할 수 있다(체크리스트를 여기로 통합하면서 대체된 기능). 원문(마크다운/HTML 소스) 편집은 **"원문 보기/편집" 토글**로만 전환. 편집 중에는 입력이 멈추면 **자동 저장**되고 상단에 저장 상태(저장 중/저장됨/저장 안 됨)가 항상 표시되며, 저장되지 않은 변경이 있으면 다른 파일로 전환하기 전에 자동 저장하고 페이지를 떠날 때는 브라우저가 경고한다. **새 창에서 보기**(.md/.html은 렌더링된 문서로 표시), **파일 공유 링크 생성** |
| 구글 드라이브 | 연결한 Google 계정(여러 개 가능)의 드라이브를 파일 브라우저와 같은 화면으로 조회·편집. 내 드라이브가 기본 root이고 공유 드라이브나 자주 찾는 폴더를 root로 추가 가능 ([구글 드라이브](#구글-드라이브) 참고) |
| 즐겨찾기 | 자주 쓰는 문서·URL을 폴더로 묶어 저장, 폴더 트리 형태의 간결한 목록(접기/펼치기 가능), 클릭 시 항상 **새 창**으로 열림, **드래그 앤 드롭으로 순서·폴더 이동**(⠿ 손잡이) |
| 메모 | 폴더 없는 자유 배치 메모판. 색깔별 메모 카드를 보드 위에 **드래그로 자유 배치**, 클릭하면 바로 Tiptap 리치 에디터로 편집(`/` 슬래시 메뉴로 목록/체크박스/인용 등 삽입), 색상은 5가지 중 선택, 제목 입력, **크기 조절**(우하단 손잡이 드래그), **접기/펼치기**(제목 줄만 남기기) |
| 자동화 스크립트 | 화이트리스트 등록·수정·삭제 UI, cron 스케줄 자동 실행, 활성/비활성 토글, 실행 로그 |
| 코드 에디터 | 스크립트 파일 직접 편집/저장 |
| 감사 로그 | 계정·권한·스크립트·파일·공유·연동·즐겨찾기·메모 변경 이력 (즐겨찾기·메모는 내용 없이 ID만 기록) |
| 사용자 관리 | Google 로그인 사용자 등록/비활성화, 페이지별 권한 설정 (관리자 전용) |
| 설정 | 외부 서비스 연동 관리 (Google Calendar 연결/해제, 향후 다른 플랫폼 추가 예정) |
| 내 계정 | 비밀번호 변경, 다른 기기 전체 로그아웃, MCP 연동용 API 토큰 발급/취소 |

### 로그인 보안

- 5회 연속 실패 시 10분간 계정 잠금
- 비밀번호는 bcrypt(cost 12) 해시로 저장
- 세션은 `tokenVersion`을 포함한 JWT — 비밀번호 변경이나 "다른 기기 모두 로그아웃" 시 기존 토큰이 즉시 무효화됨

## 파일 공유

파일 브라우저에서 파일을 선택하고 **공유** 버튼을 누르면 두 가지 방식으로 링크를 만들 수 있습니다:

- **특정 이메일 (OTP 인증)** — 공유 시 지정한 이메일 주소로만 열람이 제한됩니다. 방문자가 링크를 열면 그 이메일로 6자리 인증 코드가 발송되고, 코드를 입력해야 파일을 볼 수 있습니다. 인증은 30분간 유지되며, 그 이후 다시 방문하면 새 코드가 필요합니다.
- **전체 공개** — 링크를 아는 누구나 로그인 없이 접근 가능합니다.

생성 시 권한과 만료 기간도 선택할 수 있습니다:

- **권한**: 읽기전용(기본) 또는 읽기/쓰기. 읽기/쓰기는 텍스트·마크다운·HTML처럼 웹에서 내용을 쓸 수 있는 파일에만 적용되며(이미지/PDF 등은 항상 읽기전용), 방문자가 공유 페이지에서 바로 편집하고 저장할 수 있습니다. 전체 공개 + 읽기/쓰기 조합은 **링크를 아는 누구나 파일 내용을 덮어쓸 수 있다**는 뜻이니 주의하세요.
- **만료 기간**: 만료 안 함(기본)/1일/7일/30일. 기간이 지나면 취소된 링크와 동일하게 더 이상 열람·수정할 수 없습니다.

링크는 `/share/<토큰>`이며 소유자가 취소하거나 만료 기간이 지나기 전까지 유효합니다. 생성/취소/공유 링크를 통한 외부 편집은 감사 로그에 기록됩니다.

**OTP 이메일 발송에는 Gmail SMTP 설정이 필요합니다** — `.env`의 `GMAIL_USER`/`GMAIL_APP_PASSWORD`를 설정하세요 (Google 계정 → 보안 → 2단계 인증 → 앱 비밀번호에서 발급). 설정하지 않으면 OTP 공유를 시도할 때 안내 오류가 표시됩니다(전체 공개 공유는 이 설정 없이도 동작).

## 구글 드라이브

포털 사용자마다 자기 Google 계정을 연결합니다. 연결한 계정, root, 파일은 관리자를 포함한 다른 포털 사용자의 화면에 나오지 않습니다.

**설정**

1. [Google 로그인](#google-로그인-설정)과 같은 OAuth 클라이언트를 쓰는 Google Cloud 프로젝트에서 **Google Drive API**를 사용 설정합니다.
2. 클라이언트의 **Authorized redirect URIs**에 `https://<도메인>/api/drive/oauth/callback`을 추가합니다.
3. OAuth 앱 게시 상태가 "테스트"면 연결이 **7일마다 만료**됩니다. 계속 쓰려면 "프로덕션"으로 바꾸세요. Google 확인을 받지 않은 앱은 연결할 때 경고 화면이 나옵니다.
4. 일반 사용자에게는 `/admin/users`에서 "구글 드라이브" 권한을 줍니다.

**동작**

- `.md`/`.html`은 편집기로, `.txt`·`.csv` 등 텍스트는 원문 그대로 수정하며 자동 저장됩니다. 이미지·PDF는 미리보기, Google 문서·시트·슬라이드는 PDF로 미리 보고 Google에서 수정합니다(다운로드는 Office 형식).
- 편집하는 동안 다른 곳에서 파일이 바뀌면 덮어쓰지 않고 먼저 묻습니다. Drive API에는 원자적 비교 저장이 없어, 저장과 거의 같은 순간의 외부 수정까지 막지는 못합니다.
- 삭제하면 Drive 휴지통으로 갑니다. 같은 이름의 파일을 업로드하면 기존 파일의 내용을 바꿉니다.
- 폴더 복사는 항목 200개까지, 계정 사이의 이동·복사는 지원하지 않습니다. 항목이 5,000개를 넘는 폴더는 열 수 없습니다.
- 포털 공유 링크는 지원하지 않습니다. 링크를 받은 사람이 연결한 사람의 Drive 권한으로 파일을 열게 되기 때문입니다.
- 토큰, 계정 이메일, root 이름은 DB에 암호화해 저장하지만, 서버 관리자는 키를 가지고 있어 연결된 Drive에 접근할 수 있습니다. 감사 로그에는 파일 이름 없이 ID만 남깁니다.
- 🔒 Private 문서는 Drive에도 암호문으로 저장되어 포털에서만 열립니다. 기존 문서를 Private로 바꾸면 Drive의 이전 버전 기록에 원래 내용이 한동안 남을 수 있습니다.

## 즐겨찾기

자주 찾는 문서나 URL을 제목·주소·폴더로 저장해두는 북마크 목록입니다(`/favorites`). 폴더 트리 형태의 간결한 목록으로 표시되며(폴더는 클릭해서 접고 펼칠 수 있음), 검색으로 빠르게 찾을 수 있습니다. 항목을 클릭하면 항상 **새 창(탭)**으로 열립니다 — 포털 화면을 벗어나지 않고 참고 링크를 열어볼 수 있습니다. ⠿ 손잡이를 드래그해 같은 폴더 내 순서를 바꾸거나 다른 폴더로 옮길 수 있습니다(검색 중에는 비활성화). URL에 `http://`/`https://` 등 스킴을 생략하면(`example.com`처럼 입력) 자동으로 `https://`를 붙입니다. 외부 URL뿐 아니라 포털 내부 경로(예: `/files?path=...`, `/files/view?path=...`)도 그대로 등록할 수 있습니다.

지금 보고 있는 탭을 바로 즐겨찾기에 추가하는 크롬 익스텐션이 `chrome-extension/`에 있습니다(개인용, 웹 스토어 미등록). `/account` 페이지의 **다운로드 (.zip)** 버튼으로 저장소를 따로 받지 않고도 바로 받을 수 있습니다 — 설치/설정은 그 폴더의 README 참고. 새 백엔드 없이 기존 MCP `create_favorite`/`list_favorites` 도구와 `/account`에서 발급한 API 토큰을 그대로 씁니다.

## 설정 / 외부 연동

사이드바 하단의 ⚙ 아이콘(`/settings`)에서 외부 서비스 연동을 관리합니다. 첫 연동 대상은 **Google Calendar**(읽기 전용 가져오기)이며, 이후 다른 플랫폼도 같은 방식으로 이 페이지에 추가할 수 있는 구조입니다.

### Google Calendar 연동 (읽기 전용)

포털이 각 사용자 대신 Google Calendar를 읽을 수 있도록 **OAuth 2.0 클라이언트 ID**를 직접 발급받아야 합니다. Google 계정은 여러 개 만들 수 있는 무료 개인 프로젝트 기준 설정입니다.

1. [Google Cloud Console](https://console.cloud.google.com/)에서 새 프로젝트를 만듭니다 (또는 기존 프로젝트 사용).
2. **APIs & Services → Library**에서 `Google Calendar API`를 검색해 사용 설정(Enable)합니다.
3. **APIs & Services → OAuth consent screen**에서 동의 화면을 구성합니다.
   - User Type: **External** 선택 (개인 Gmail 계정이라면 Internal 옵션이 없습니다) → 앱 이름/이메일 등 필수 항목만 입력하고 저장.
   - Scopes 단계는 건너뛰어도 됩니다 (실제 요청 scope는 코드에서 지정).
   - Test users 단계에서 **본인의 Gmail 주소를 추가**하세요 — 앱을 "게시(Publish)"하지 않고 테스트 모드로 두면, 등록된 테스트 사용자만 로그인할 수 있습니다. 개인 용도라면 게시하지 않고 이 상태로 계속 사용해도 됩니다.
4. **APIs & Services → Credentials → Create Credentials → OAuth client ID**를 선택합니다.
   - Application type: **Web application**
   - Authorized redirect URIs에 다음을 정확히 추가합니다:
     - `https://<실제 배포 도메인>/api/integrations/google/callback` (예: `https://portal.example.com/api/integrations/google/callback`)
     - 로컬 개발도 함께 쓰려면 `http://localhost:3000/api/integrations/google/callback`도 추가
   - 생성 후 발급되는 **클라이언트 ID**와 **클라이언트 보안 비밀(Client secret)**을 복사합니다.
5. `.env`에 다음을 채웁니다:
   ```
   GOOGLE_CLIENT_ID="<클라이언트 ID>"
   GOOGLE_CLIENT_SECRET="<클라이언트 보안 비밀>"
   ```
6. 서버를 재시작(또는 재배포)한 뒤 `/settings` 페이지에서 **Google 계정 연결**을 누르면 동의 화면으로 이동하고, 승인하면 연동이 완료됩니다.

연동되면 `할일 · 일정` 페이지의 캘린더 뷰에 해당 월의 Google Calendar 기본(primary) 캘린더 일정이 함께 표시됩니다(📅 아이콘, 클릭 시 Google Calendar에서 새 창으로 열림). 포털에서 이 일정을 만들거나 수정·삭제할 수는 없습니다 — 읽기 전용 가져오기입니다. 액세스 토큰은 만료 시 저장된 refresh token으로 자동 갱신되며, `/settings`에서 언제든 연동을 해제할 수 있습니다(해제 시 저장된 토큰은 즉시 삭제됩니다).

`GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`을 설정하지 않으면 연동 버튼을 눌러도 안내 오류만 표시되고, 다른 기능에는 영향이 없습니다.

## MCP 연동

외부 MCP 클라이언트(Claude Desktop, Claude Code 등)가 이 포털의 기능을 도구로 직접 호출할 수 있습니다. 새 도구를 추가해도 별도 배포 설정 변경은 필요 없습니다 — `lib/mcp/build-server.ts`에 `server.registerTool(...)`만 추가하면 됩니다.

### 연결 방법 1 — 수동 토큰 (Claude Code / Claude Desktop)

1. `/account` 페이지의 **API 토큰** 섹션에서 토큰을 발급합니다 (이름만 붙이면 되고, 토큰 값은 발급 시 한 번만 표시되니 바로 복사해두세요).
2. MCP 클라이언트에 다음을 설정합니다:
   - **엔드포인트**: `https://<도메인>/mcp` (Streamable HTTP 전송)
   - **헤더**: `Authorization: Bearer <발급받은 토큰>`
3. 세션을 유지하지 않는 stateless 방식이라, 요청마다 토큰을 새로 검증합니다 — 별도 로그인 절차 없이 토큰만 유효하면 바로 호출됩니다. 토큰은 관리자만 발급할 수 있고, 토큰이 유효하면 아래 도구 전부에 접근할 수 있습니다.
4. 토큰을 더 이상 쓰지 않으면 `/account`에서 **취소**하세요 (사용 이력은 감사 로그에 `via: "mcp"`로 남는 액션들로 확인 가능).

### 연결 방법 2 — claude.ai 커넥터 (웹 · 모바일 앱)

claude.ai 웹/모바일 앱은 클라이언트에 직접 헤더를 넣는 방식 대신 OAuth 2.1 연결을 기대합니다 —
그래서 위 방법 1과는 별도로, 이 포털이 자체 OAuth 인가 서버 역할도 겸합니다
(`/.well-known/oauth-authorization-server`, `/oauth/register`, `/oauth/authorize`, `/oauth/token`,
`lib/oauth.ts`). 커넥터 UI의 정적 헤더(현재 베타) 방식은 모바일 앱에서 도구 호출 시 인증 오류가
나는 경우가 있어, 모바일까지 안정적으로 쓰려면 이 방법을 권장합니다.

1. claude.ai 웹 → **설정 → 커넥터 → 커넥터 추가**에서 `https://<도메인>/mcp`를 등록합니다.
   claude.ai가 자동으로 클라이언트를 등록(Dynamic Client Registration)하고 로그인 화면으로
   이동시킵니다.
2. 포털 **관리자** 계정으로 로그인 후 "허용"을 누르면 연결이 완료됩니다 — 이 계정이 곧 전체 접근 권한이므로
   별도 권한 범위 선택은 없습니다.
3. 이후 모바일 Claude 앱에서도 같은 커넥터가 자동으로 나타나 도구를 호출할 수 있습니다(모바일
   앱에서 새 커넥터를 직접 추가할 수는 없고, 웹에서 먼저 연결해야 합니다).
4. 액세스 토큰은 1시간 만료(JWT, DB에 저장하지 않음)이고 리프레시 토큰으로 자동 갱신됩니다.
   연결을 끊으려면 claude.ai 쪽 커넥터 설정에서 연결 해제하세요(리프레시 토큰은 회전마다 이전
   토큰이 폐기되므로, 별도 해제 없이도 claude.ai가 더 이상 갱신을 시도하지 않으면 자연히 만료됩니다).
5. `MCP_OAUTH_SECRET` 환경변수가 필요합니다(`SESSION_SECRET`과 동일하게 `openssl rand -base64 32`로 생성 — 용도가 다른 토큰이라 시크릿도 분리).

### 생성·삭제·실행 전 확인 단계

자연어 요청만으로는 분류가 애매하거나, 삭제·스크립트 실행처럼 되돌리기 어려운 작업을
AI가 혼자 판단해 바로 실행해버릴 위험이 있습니다. 그래서 `create_todo`(분류가 애매한
생성)와 `delete_todo`/`delete_file`/`delete_drive_file`/`delete_favorite`/`delete_note`/`run_script`
(되돌리기 어려운 작업) 7개 도구는 `confirm` 파라미터로 2단계로 동작합니다:

1. `confirm`을 생략하거나 `false`로 호출 — 아무것도 바뀌지 않고, 무엇을 하려는 것인지
   설명하는 텍스트만 돌아옵니다.
2. 그 설명을 사용자에게 보여주고 명시적으로 동의를 받은 뒤에만 `confirm: true`로 다시
   호출 — 이때 실제로 생성/삭제/실행됩니다.

MCP 클라이언트(모델)가 이 2단계를 실제로 따르는지는 도구 설명으로 강하게 지시할 뿐 강제할 수는
없습니다 — MCP의 "elicitation"(서버가 사용자 확인을 요청하는 공식 메커니즘)은 클라이언트별
지원이 아직 들쭉날쭉하기 때문입니다. 다만 `confirm` 게이트 자체는 서버 쪽 로직이라 어떤
클라이언트로 호출하든(모바일 포함) 동일하게 적용되며, 두 번째 호출 전까지는 절대 데이터가
바뀌지 않는다는 점은 보장됩니다.

### 제공 도구 (38개)

| 분류 | 도구 | 설명 |
|---|---|---|
| 할일 | `list_todos` | 할일 목록 조회 (상태/상위 할일 ID로 필터) |
| | `create_todo` | 할일 생성 (하위 할일은 `parentId` 지정, `status` 기본값 `todo`) |
| | `update_todo` | 제목·설명·프로젝트·태그·반복·마감일·상태(`todo`/`in_progress`/`done`) 수정 |
| | `reorder_todo` | 표시 순서 변경 (같은 상위 할일 그룹 내에서 `beforeId`/`afterId` 사이로 이동) |
| | `delete_todo` | 삭제 (하위 할일도 함께 삭제) |
| 파일 | `list_files` | `SYNC_FOLDER_PATH` 폴더 내용 나열 |
| | `read_file` | 텍스트 파일 읽기 (최대 200KB, 바이너리 미지원) |
| | `write_file` | 텍스트 파일 생성/덮어쓰기 |
| | `delete_file` | 파일/폴더 삭제 |
| | `rename_file` | 이름 변경/이동 |
| | `mkdir` | 폴더 생성 |
| 공유 | `create_share_link` | 공유 링크 생성 (`scope`: `public` 또는 `email_otp` + `email`, `permission`: `read`(기본)/`write`, `expiresInDays`: 만료 기간) |
| | `list_share_links` | 특정 파일의 활성 공유 링크 조회 (권한·만료일 포함) |
| | `revoke_share_link` | 공유 링크 취소 |
| 구글 드라이브 | `list_drive_roots` | 연결된 계정, root, 추가할 수 있는 공유 드라이브 조회 |
| | `add_drive_root` | 폴더나 공유 드라이브를 root로 추가 (ID 또는 링크) |
| | `remove_drive_root` | root를 목록에서 제거 (실제 폴더는 유지) |
| | `list_drive_files` | 폴더 내용 나열 |
| | `read_drive_file` | 텍스트 파일 읽기 (최대 200KB, Google 문서·시트·슬라이드는 텍스트로 변환) |
| | `write_drive_file` | 텍스트 파일 생성/덮어쓰기 |
| | `move_drive_file` | 이름 변경/이동/복사 |
| | `delete_drive_file` | Drive 휴지통으로 이동 |
| | `create_drive_folder` | 폴더 생성 |
| 자동화 | `list_scripts` | 등록된 화이트리스트 스크립트 + 최근 실행 상태 |
| | `run_script` | 스크립트 실행 |
| | `get_run_logs` | 실행 로그 조회 (스크립트/개수로 필터) |
| 코드 에디터 | `read_script_file` | 스크립트 소스 읽기 |
| | `write_script_file` | 스크립트 소스 저장 |
| | `list_script_files` | `SCRIPTS_PATH`의 파일 목록 |
| 즐겨찾기 | `list_favorites` | 즐겨찾기 목록 조회 (폴더로 필터) |
| | `create_favorite` | 즐겨찾기 추가 |
| | `update_favorite` | 제목·URL·폴더 수정 |
| | `delete_favorite` | 즐겨찾기 삭제 |
| 메모 | `list_notes` | 메모 목록 조회 |
| | `create_note` | 메모 추가 |
| | `update_note` | 제목·내용·색상·위치·크기·접힘 상태 수정 |
| | `delete_note` | 메모 삭제 |
| 감사 로그 | `list_audit_log` | 계정·스크립트·파일·공유 변경 이력 조회 |

🔒 Private 항목은 목록에 `private: true`와 "🔒 비공개 항목"으로만 나옵니다. 서버가 내용을 모르기 때문에 읽기·수정·공유는 거부되고, 할일 순서 변경·삭제처럼 내용이 필요 없는 작업만 됩니다. 암호문구를 다루는 도구와 Google 계정을 연결·해제하는 도구는 없습니다.

각 도구는 웹 UI가 호출하는 것과 동일한 `lib/` 함수(파일 경로 안전 검사, 화이트리스트 스크립트 검증, 감사 로그 기록 등)를 그대로 거치므로 동작·안전장치가 웹과 동일합니다. 계정 추가나 접근 권한을 다루는 도구는 없습니다. 외부 AI가 권한을 바꿀 수 없도록 의도적으로 뺐습니다.

## 로컬 개발 환경 실행

```bash
# 1. 의존성 설치
npm install

# 2. 환경변수 설정
cp .env.example .env
# .env의 SESSION_SECRET을 openssl rand -base64 32 등으로 교체 권장
# DATA_ENCRYPTION_KEY는 필수: openssl rand -base64 32 결과를 넣고 따로 보관
# 파일 공유 OTP를 쓰려면 GMAIL_USER/GMAIL_APP_PASSWORD도 설정

# 3. PostgreSQL 기동 (docker compose가 db 서비스만 띄움)
docker compose up -d db

# 4. 스키마 마이그레이션 + 초기 데이터 시드
npm run prisma:migrate
npm run prisma:seed

# 5. 개발 서버 실행
npm run dev
```

`http://localhost:3000`(또는 지정한 포트)에서 접속. 시드 시 생성되는 계정은 `.env`의 `ADMIN_EMAIL` / `ADMIN_PASSWORD`(기본값 `admin@example.com` / `ChangeMe123!`)입니다. **로그인 후 사이드바의 계정 영역 → 내 계정에서 반드시 비밀번호를 바꾸세요.**

## 환경변수

| 변수 | 설명 |
|---|---|
| `DATABASE_URL` | PostgreSQL 연결 문자열 |
| `SESSION_SECRET` | 세션 JWT 서명 키. 반드시 무작위 값으로 교체 |
| `DATA_ENCRYPTION_KEY` | 개인 데이터 암호화 키(필수, `openssl rand -base64 32`). **잃거나 바꾸면 데이터를 복구할 수 없습니다.** DB 백업과 다른 곳에 사본을 보관하세요 ([데이터 암호화](#데이터-암호화) 참고) |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | 시드 시 생성되는 계정 (upsert이므로 재시드해도 안전) |
| `SYNC_FOLDER_PATH` | 파일 브라우저가 노출할 실제 폴더 경로 |
| `SCRIPTS_PATH` | 화이트리스트 자동화 스크립트가 위치한 폴더 경로 |
| `GMAIL_USER` / `GMAIL_APP_PASSWORD` | 파일 공유 OTP 이메일 발송용 Gmail SMTP 계정 |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google 로그인, 구글 드라이브, Google Calendar 읽기 전용 연동용 OAuth 2.0 클라이언트 (설정 방법은 [Google 로그인 설정](#google-로그인-설정), [설정 / 외부 연동](#설정--외부-연동) 참고) |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | `docker-compose.yml`의 db 서비스 계정 (docker 배포 시에만 사용) |

## Docker로 배포하기

```bash
cp .env.example .env   # 값 채운 뒤
docker compose up -d
```

- `app` 컨테이너는 시작할 때 `docker-entrypoint.sh`가 **자동으로** `prisma migrate deploy` → 시드(upsert라 여러 번 실행해도 안전) → 서버 기동 순으로 처리합니다.
- 서버 프로세스 자체가 cron 스케줄러를 포함하므로, 컨테이너가 떠 있는 동안 등록된 스크립트가 설정한 일정대로 자동 실행됩니다.
- 호스트의 실제 폴더를 연결하려면 `HOST_SYNC_FOLDER`, `HOST_SCRIPTS_FOLDER` 환경변수로 경로를 지정하세요.
- 컨테이너 이름은 `individualportal`로 고정되어 있고, nginx proxy manager가 있는 `docker_default` 네트워크에도 자동으로 연결됩니다(리버스 프록시가 컨테이너 이름으로 접근하는 구성이라면 그대로 맞습니다 — 다른 구성이면 `docker-compose.yml`의 `networks`/`container_name`을 환경에 맞게 조정하세요).
- 코드를 바꾼 뒤에는 `docker compose build app && docker compose up -d`로 재배포하세요.

## 자동화 스크립트 추가하기

`자동화 스크립트` 페이지의 **+ 스크립트 등록** 버튼에서 파일명 · 설명 · cron 표현식(분 시 일 월 요일, 예: `0 9 * * *`)을 입력하면 됩니다. "서버에 새 파일 생성"을 체크하면 `SCRIPTS_PATH`에 기본 템플릿 파일이 자동 생성되고, 곧바로 `코드 에디터`에서 내용을 채울 수 있습니다.

## 프로젝트 구조

```
app/
  actions/         서버 액션 (로그인, 계정, 사용자/권한, 할일, 스크립트, 검색, 알림, 공유, 토큰)
  api/files/       파일 브라우저용 REST 라우트 (list/read/write/delete/rename/upload, 파일 내용은 항상 원본 바이트로 응답)
  api/drive/       구글 드라이브용 REST 라우트 (파일 브라우저와 같은 구성) + 계정 연결 OAuth
  api/auth/        Google 로그인 시작/콜백, 만료 세션 정리
  api/integrations/google/  Google Calendar OAuth 시작/콜백/연동 해제 라우트
  mcp/route.ts     MCP 서버 엔드포인트 (Streamable HTTP, API 토큰 인증)
  share/[token]/   공개/OTP 파일 공유 페이지 + raw 서빙 라우트
  (portal)/        인증된 사용자만 접근하는 페이지들 (settings 포함)
components/        클라이언트 컴포넌트
lib/
  auth.ts          JWT 세션 발급/검증, 비밀번호 해시
  api-auth.ts      MCP용 API 토큰 발급/검증
  session.ts       현재 로그인 사용자 조회 (tokenVersion 검증 포함)
  guard.ts         로그인/페이지 권한 확인 헬퍼
  permissions.ts   페이지별 권한 판정, 일반 사용자에게 줄 수 있는 페이지 목록
  google-login.ts  Google 로그인(OIDC) 코드 교환, ID 토큰 검증
  google-drive.ts / drive-api.ts   Google Drive 계정·root·파일 작업, API 오류 응답
  file-types.ts    확장자별 미리보기 종류, Content-Type, 파일 응답 보안 헤더
  files.ts         SYNC_FOLDER_PATH 안전 경로 처리, 경로 탈출 방지
  share.ts / share-otp-auth.ts / mailer.ts   공유 링크 토큰, OTP 인증 쿠키, Gmail 발송
  google-calendar.ts  Google OAuth 토큰 교환/갱신, 캘린더 이벤트 조회 (읽기 전용)
  scripts-fs.ts    SCRIPTS_PATH 스크립트 파일 읽기/쓰기/생성/삭제
  run-script.ts    화이트리스트 스크립트 실행 공통 로직
  cron.ts          5필드 cron 파서/매처, 한글 라벨 변환
  audit.ts         감사 로그 기록 헬퍼
  render-html.ts   마크다운/HTML 렌더링 + sanitize (서버와 브라우저 공용)
  markdown.ts      공유 문서 페이지 렌더링
  prisma.ts        Prisma 클라이언트 (저장·조회 시 자동 암호화/복호화, 기존 데이터 변환)
  data-crypto.ts   서버 키 암호화, 암호화 대상 필드 목록
  vault-crypto.ts  Private용 브라우저 암호화 (암호문구, 복구 키)
  private-item.ts / private-files.ts   Private 항목·문서 형식과 덮어쓰기 방지
  mcp/build-server.ts  MCP 툴 38개 등록
prisma/
  schema.prisma    DB 스키마
  seed.ts          계정/데모 데이터 시드
instrumentation.ts 서버 시작 시 기존 데이터 암호화, cron 스케줄러 기동 (30초 tick)
proxy.ts           인증 안 된 요청을 로그인 페이지로 리다이렉트. /api, /mcp, /share는 자체 인증을 쓰므로 통과시킴. 리버스 프록시 뒤에서 X-Forwarded-Proto/Host를 신뢰해 리다이렉트 URL을 만듦
```

## 알려진 제한 사항 / 다음 단계

- **2단계 인증(TOTP)**, **에러 모니터링(Sentry 등)**, **자동 DB 백업**은 미구현입니다. 필요하면 관련 정보(인증 앱 종류, Sentry DSN, 백업 저장 위치 등)를 알려주면 추가할 수 있습니다.
- 반응형 레이아웃(사이드바 접기, 좁은 화면에서 컬럼 쌓기 등)은 적용되어 있지만, 실제 모바일 기기에서의 테스트나 자동화 테스트(단위/E2E)는 아직 없습니다.
- 스크립트 실행은 동기 방식(최대 30초 타임아웃)이라 오래 걸리는 작업에는 적합하지 않습니다.
- 세션은 무상태 JWT라 "모든 기기 로그아웃"(tokenVersion 증가)만 가능하고, 기기별 개별 로그아웃은 지원하지 않습니다.
- 공유 OTP는 시간당 5회로 재발송을 제한합니다. 코드는 10분간 유효하며, 인증 성공 시 30분간 재인증 없이 열람 가능합니다.
- Google Calendar 연동은 기본(primary) 캘린더 하나만 읽어오며, 포털에서 만든 할일을 Google Calendar 쪽으로 내보내는 기능(양방향 동기화)은 없습니다.
