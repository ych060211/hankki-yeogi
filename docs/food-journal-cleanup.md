# 푸드 저널 이미지 정리

## 로컬 설정

검증에 사용한 Node.js 버전은 26.12.1입니다. 저장소 루트에서 `npm ci`로 잠금 파일에 고정된 패키지를 설치하고, `.env.local.example`을 참고해 루트의 `.env`를 설정하세요. 웹앱과 정리 명령이 같은 설정을 읽습니다.

- Neon 연결은 `DATABASE_URL`을 사용합니다.
- 지도 표시는 `NEXT_PUBLIC_KAKAO_JS_KEY`, 지역·주소 조회와 도보 길찾기는 `KAKAO_REST_API_KEY`를 사용합니다.
- 저널 사진은 `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`을 사용합니다. 실제 자격 증명은 로컬 `.env` 또는 배포 환경의 비밀 설정에 입력합니다.
- AI 홍보 소개문을 사용할 경우 `OPENAI_API_KEY`를 설정합니다.

새 Neon 브랜치에서는 `db/001-operator-restaurants.sql`부터 `db/006-food-journal.sql`까지 번호 순서대로 적용합니다. 이미 마이그레이션이 적용된 공유 브랜치는 현재 적용 상태를 먼저 확인하세요. `npm run dev`를 실행하면 기본 주소는 `http://localhost:3000`입니다.

## 실행 명령

이미지 정리는 웹앱과 별도로 실행하는 배치입니다. 기본 명령은 Neon의 정리 대상 건수만 읽어 출력합니다.

```sh
npm run journal:cleanup
npm run journal:cleanup -- --dry-run
```

실제 실행은 아래 옵션이 필요합니다. 대상 환경의 `DATABASE_URL`과 Cloudinary 서버 설정을 먼저 확인하세요. 저장소 루트에 `.env`가 있으면 Node가 읽으며, 실행 환경에 이미 설정된 값이 우선합니다. 개발 중 정리 동작을 반복 검증하려면 격리 DB와 모의 Cloudinary를 연결하세요.

```sh
npm run journal:cleanup -- --execute
npm run journal:cleanup -- --execute <실패-작업-UUID>
```

일반 실행은 만료된 미사용 업로드를 정리 큐에 넣고, 중단된 공개 전환을 복구하며, 게시글·이미지 삭제로 큐에 들어간 자산을 처리합니다. 각 단계에서 최대 10건을 처리합니다. 마지막 명령은 지정된 실패 작업 한 건을 다시 대기열에 넣은 뒤 일반 배치를 실행합니다.

로그는 실행 모드, 대상 건수, 결과 건수만 포함합니다. dry-run 수치는 조회 시점의 스냅샷이며, 처리 중 새로 생성된 정리 작업은 실제 결과에 추가될 수 있습니다. `pending` 작업은 다음 예정 시각 이후 다시 처리됩니다. `failed`는 원인을 확인한 다음 다시 등록할 수 있습니다. `leaseLost`는 다른 작업자가 만료된 임대를 회수했거나 현재 임대가 끝났음을 뜻합니다.

## 개발 환경에서 주기적으로 확인

별도 터미널에서 기본 모드로 5분마다 대상을 확인할 수 있습니다. 종료하려면 Ctrl+C를 누르세요.

```sh
while true; do
  npm run journal:cleanup
  sleep 300
done
```

격리 환경에서 실제 정리를 반복 검증할 때는 위 반복문의 npm 명령에 `-- --execute`를 추가합니다.

## 배포 환경에서 자동 실행

배포 환경을 결정한 뒤 해당 환경의 예약 작업이나 호스트 크론에 `npm run journal:cleanup -- --execute`를 등록합니다. 작업 디렉터리는 저장소 루트로 지정하고, 프로젝트 호환 Node.js와 운영 환경의 비밀 설정을 예약 작업에 연결합니다. 처음에는 5~15분 간격으로 실행하고 대기 건수와 실패 건수를 보며 주기를 조정합니다.

실행 간격이 겹치면 PostgreSQL 행 잠금이 작업을 나누고, 임대가 만료된 작업은 이후 실행에서 회수됩니다. 공개 전환 복구와 삭제 처리에는 만료된 실행의 결과를 반영하지 않도록 상태와 임대 조건을 사용합니다. Next.js 요청·시작·재시작 경로에서 이 명령을 호출할 필요는 없습니다.
