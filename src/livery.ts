export const redCar = '#f13c20'
export const blueCar = '#2260ec'
export const colorFor = (seat: number) => (seat === 0 ? 'Red' : 'Blue')
// Tiny plan view of the open-wheel car. These paths also label the seats
// in the invite and result without loading the model on the home page.
function shape(blue: boolean, x: number, y: number) {
  return `<g transform="translate(${x} ${y})" fill="${blue ? blueCar : redCar}">
    <path fill="#15201f" d="M-12 8h24v2h-24zM-11 33h22v2h-22zM-7 13h14l1 18H-8zM-7 40H7v6H-7z"/>
    <g fill="#15201f">
      <rect x="-12" y="5" width="5" height="9" rx="1.5"/><rect x="7" y="5" width="5" height="9" rx="1.5"/>
      <rect x="-12.2" y="30" width="6.1" height="10" rx="1.5"/><rect x="6.1" y="30" width="6.1" height="10" rx="1.5"/>
    </g>
    <path d="M-10 0q10 2 20 0v4H3L4 14l4 3v9l-3 6-1 8h-8l-1-8-3-6v-9l4-3L-3 4h-7z"/>
    <path fill="#fff" d="M-1 5h2v9h-2zM-8 16l3 1-1 10-2-2zm16 0-3 1 1 10 2-2zM-1 27h2v10h-2z"/>
    <path fill="#13201f" d="M0 15c6 0 3 10 0 11-3-1-6-11 0-11"/>
    <circle cy="20" r="2" fill="${blue ? '#fafafa' : '#e1fd41'}"/>
    <path d="M-8 41H8v4H-8z"/>
  </g>`
}
export const miniature = (which: 'one' | 'two' | 'blue' = 'one') =>
  `<svg viewBox="-35 0 70 58" aria-hidden="true" class="tiny-car">${which === 'two' ? shape(true, 15, 11) + shape(false, -15, 1) : shape(which === 'blue', 0, 6)}</svg>`
