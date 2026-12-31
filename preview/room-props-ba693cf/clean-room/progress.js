export function allRoomsLit(rooms) {
  return rooms.length > 0 && rooms.every(room => room.bulbInstalled && room.lightOn);
}
