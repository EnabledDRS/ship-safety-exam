# 생년월일 신청 · 관리자 승인 · 기기 간 진도

이 브랜치는 게시 전 설정이 필요합니다. 기존 GitHub Pages 주소는 유지합니다. 문제와 진도는 Cloudflare Worker 및 비공개 D1에서 승인된 개인 키로만 읽을 수 있습니다. 신청 시 사이트에서 지정한 12자리 신청 번호로 확인하세요. 동일 생년월일이라도 승인·진도는 별개입니다. 새 기기는 원래 승인된 화면의 개인 연결 키를 입력해야 합니다. 키는 다른 사람에게 공유하지 마세요.

1. Cloudflare 계정에서 Workers Free의 D1 데이터베이스를 생성하고 Wrangler 설정의 `database_id`에 넣습니다. 요금제는 무료 그대로 유지합니다.
2. `npx wrangler d1 execute DB --config approval/wrangler.toml --remote --file approval/schema.sql`로 테이블을 만듭니다.
3. 아래 명령으로 기존 125문항을 추출해 비공개 D1에 올립니다. /tmp 출력은 커밋하지 마세요.
   ```sh
   git show origin/main:index.html | node scripts/export-bank.mjs | node approval/seed-sql.mjs > /tmp/ship-safety-seed.sql
   npx wrangler d1 execute DB --config approval/wrangler.toml --remote --file /tmp/ship-safety-seed.sql
   rm /tmp/ship-safety-seed.sql
   ```
4. 승인 서버를 배포하고, 32바이트 무작위 16진 관리자 키를 로컬에서 생성한 뒤 그 값을 Worker의 `ADMIN_KEY` secret으로 저장합니다. 채팅과 Git에 키를 남기지 마세요. 사용자 로그인에는 구글·비밀번호·메일이 필요하지 않습니다. 운영자는 사이트 관리자 화면에 이 키를 입력합니다. 짧은 번호가 필요한 경우 별도의 `ADMIN_PIN` Secret에 8자리 숫자를 설정할 수 있습니다. PIN 인증은 전체 사이트에서 15분 구간당 연속 6회 실패 시 제한되며, 긴 복구 키는 계속 사용 가능합니다.
   ```sh
   npx wrangler deploy --config approval/wrangler.toml
   npx wrangler secret put ADMIN_KEY --config approval/wrangler.toml
   ```
5. `approval-config.mjs`에 Worker의 HTTPS origin만 넣습니다. 실제 승인 및 거부, 동일 생년월일인 두 신청자의 분리, 별도 기기 연결, 회수 후 차단을 확인한 뒤 운영 사이트를 전환합니다.
6. 기존 진도는 원래 기기의 같은 브라우저에 남습니다. 승인 후 **이 브라우저의 이전 진도 가져오기**로 옮기면 서버에는 진도만 전송되고 생년월일과 원본 저장소는 건드리지 않습니다. 이미 새 진도가 있으면 이전 기록으로 덮어쓰지 않습니다.

공개 저장소의 과거 커밋에 포함된 문제와 생년월일 해시는 과거 공개 기록에서 별도로 제거하지 않는 한 남습니다. 이 브랜치는 이전 커밋 기록을 변경하지 않습니다.
