// Fictitious local-only identities. Gmail-format addresses are login IDs,
// not verified mailboxes and must never receive application email.
export const originalAccountPlan = [
  { email: 'khachmau01@furniture.local', displayName: 'Khách mẫu 01', role: 'CUSTOMER' },
  { email: 'khachmau02@furniture.local', displayName: 'Khách mẫu 02', role: 'CUSTOMER' },
  { email: 'khachmau03@furniture.local', displayName: 'Khách mẫu 03', role: 'CUSTOMER' },
  { email: 'khachmau04@furniture.local', displayName: 'Khách mẫu 04', role: 'CUSTOMER' },
  { email: 'nhanvienmau01@furniture.local', displayName: 'Nhân viên mẫu 01', role: 'STAFF' },
] as const;

export const currentAccountPlan = [
  { email: 'nguyenminhanh.ws4e07fe5af4@gmail.com', displayName: 'Nguyễn Minh Anh', role: 'CUSTOMER' },
  { email: 'tranhoangnam.ws6254e50ebc@gmail.com', displayName: 'Trần Hoàng Nam', role: 'CUSTOMER' },
  { email: 'lethaovy.wsc122368408@gmail.com', displayName: 'Lê Thảo Vy', role: 'CUSTOMER' },
  { email: 'phamduchuy.wsb04afa0f72@gmail.com', displayName: 'Phạm Đức Huy', role: 'CUSTOMER' },
  { email: 'vothanhtung.wsa1f9897974@gmail.com', displayName: 'Võ Thanh Tùng', role: 'STAFF' },
] as const;

export const shortEmailAccountPlan = [
  { email: 'nguyenminhanh@gmail.com', displayName: 'Nguyễn Minh Anh', role: 'CUSTOMER' },
  { email: 'tranhoangnam@gmail.com', displayName: 'Trần Hoàng Nam', role: 'CUSTOMER' },
  { email: 'lethaovy@gmail.com', displayName: 'Lê Thảo Vy', role: 'CUSTOMER' },
  { email: 'phamduchuy@gmail.com', displayName: 'Phạm Đức Huy', role: 'CUSTOMER' },
  { email: 'vothanhtung@gmail.com', displayName: 'Võ Thanh Tùng', role: 'STAFF' },
] as const;
