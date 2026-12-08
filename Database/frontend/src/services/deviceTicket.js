/**
 * "Vé điện tử" trên thiết bị của người gửi xe: biển số + mã vé.
 * Thay cho tài khoản — người dân không phải đăng ký / đăng nhập.
 * Lưu localStorage để mở lại app vẫn thấy xe của mình.
 */
const KEY = 'parkgo.myTicket';

export function loadTicket() {
  try {
    const t = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return t?.plate && t?.ticket ? t : null;
  } catch {
    return null;
  }
}

export function saveTicket(ticket) {
  try {
    if (ticket) localStorage.setItem(KEY, JSON.stringify({ plate: ticket.plate, ticket: ticket.ticket }));
    else localStorage.removeItem(KEY);
  } catch { /* bộ nhớ bị chặn — vẫn dùng được trong phiên hiện tại */ }
}
