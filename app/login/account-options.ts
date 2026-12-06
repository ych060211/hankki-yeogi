export const accountOptions = [
  { href: "/consumer", sessionField: "nickname", title: "소비자로 시작하기",
    description: "맛집 탐색, 즐겨찾기, 나만의 미식 기록", destination: "마이페이지" },
  { href: "/operator", sessionField: "email", title: "사장님으로 시작하기",
    description: "우리 가게 등록, 제휴 관리, 가게 홍보", destination: "내 가게 관리" },
] as const;
