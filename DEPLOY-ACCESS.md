# 구글 로그인과 접근 승인 배포

기존 GitHub Pages 배포를 유지한 채 별도 브랜치에서 검증하세요. 이 브랜치를 설정 없이 main에 병합하면 로그인 연결 준비 화면만 표시됩니다.

1. 소유자 계정의 [Firebase Console](https://console.firebase.google.com/)에서 Spark 프로젝트와 Web 앱을 만들고 Authentication의 Google 제공자를 활성화합니다. Authorized domains에 enableddrs.github.io를 등록합니다. Web 앱 설정을 firebase-config.mjs에 넣습니다. 서비스 계정 키는 파일이나 Git에 넣지 않습니다.
2. Firestore 기본 데이터베이스를 잠금 상태로 생성합니다. Rules 탭에서 firestore.rules 전체를 게시합니다. 이 규칙은 Google 인증을 요구하며, 승인 전에는 문제와 진도를 읽을 수 없고 자신의 신청만 생성할 수 있습니다.
3. 배포 전 기존 Git 저장소에서 `git show origin/main:index.html | node scripts/export-bank.mjs > /tmp/ship-safety-bank.json`로 125문항을 추출합니다 (병합 전 실행). Firestore 콘솔에서 exam 컬렉션, bank 문서를 만들고 json 문자열 필드를 추가해 추출한 JSON 한 줄을 입력합니다. JSON이나 생년월일은 Git에 추가하지 않습니다.
4. 승인 화면 담당자가 먼저 Google 로그인합니다. Firebase Authentication의 Users 탭에서 담당자의 정확한 UID를 확인하고 Firestore 콘솔에 admins/{UID} 문서(예: role 문자열 값 owner)를 만듭니다. 사이트에서 새로고침하면 접근 승인 관리 메뉴가 표시됩니다. 관리자 문서의 쓰기 권한은 사이트 이용자에게 없습니다.
5. 별도 미리보기에서 승인 계정과 별도의 비승인 계정으로 검사: 로그인, 신청, 대기, 승인 후 문제 열림, 새 기기의 진도 복원, 다른 계정 데이터 분리, 권한 회수, 기존 로컬 진도 가져오기. 그런 다음 메인 배포를 교체합니다.

## 진도 이전 / 공개 이력

기존 GitHub Pages 코드에서는 SYNC가 false이므로 기존 진도는 각 기기·브라우저의 로컬 저장소에 있습니다. 같은 사이트 주소와 같은 브라우저에서 새 계정으로 로그인해 승인받은 뒤 **이 브라우저의 이전 진도 가져오기**를 사용합니다. 생년월일은 그 브라우저의 이전 진도를 찾는 데만 사용되고 서버로 보내지 않습니다. 원본은 지우지 않고, 이미 계정에 저장된 진도도 덮어쓰지 않습니다. 여러 기기에 진도가 있다면 원하는 기록이 있는 기기에서 먼저 가져오세요. 이전에 다른 호스트에서 따로 사용한 기록은 이 기능이 옮기지 않습니다.

새 배포에는 문제나 생년월일 해시가 없지만, 기존 공개 커밋에 이미 있던 자료는 Git 기록을 별도로 처리하지 않으면 남습니다. 새 배포부터 접근을 제한하는 것과 과거 공개 기록의 회수는 별개입니다.
