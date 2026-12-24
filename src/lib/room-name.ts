// "Room 104" once, whether the office wrote "104" or "Room 104".
export const roomName = (room: string) => (/^room\b/i.test(room) ? room : `Room ${room}`);
