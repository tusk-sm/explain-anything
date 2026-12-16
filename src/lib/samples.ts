// Handwritten fixtures: prompt examples and offline samples, never returned from /api/chat.
export const projectileExample = `root = Experiment("Why does a faster throw land farther?", "physics", [intro, scene, speed, watch, reset])
intro = Note("At a fixed 45° launch angle, without air resistance and landing at the starting height, a faster throw stays in the air longer and covers more ground each second. Doubling its speed makes the range four times as long.")
$t = 0
$speed = 20
flight = @Clamp($t, 0, $speed * 0.1443)
scene = LiveScene("Throw at 45°, 1 m = 4 px", [{kind: "line", x1: 0, y1: 210, x2: 400, y2: 210, color: "muted"}, {kind: "text", x: 30, y: 228, text: "start", size: 11, color: "muted"}, {kind: "circle", x: 30 + 4 * $speed * $speed / 9.8, y: 210, r: 4, color: "orange"}, {kind: "text", x: 30 + 4 * $speed * $speed / 9.8, y: 228, text: "lands at " + @Round($speed * $speed / 9.8) + " m", size: 11, anchor: "middle", color: "orange"}, {kind: "line", x1: 30 + 2.83 * $speed * flight, y1: 210 - 4 * ($speed * 0.7071 * flight - 4.9 * flight * flight), x2: 30 + 2.83 * $speed * flight + 2 * $speed * 0.7071, y2: 210 - 4 * ($speed * 0.7071 * flight - 4.9 * flight * flight) - 2 * ($speed * 0.7071 - 9.8 * flight), arrow: true, color: "rose"}, {kind: "circle", x: 30 + 2.83 * $speed * flight, y: 210 - 4 * ($speed * 0.7071 * flight - 4.9 * flight * flight), r: 7, color: "blue", fill: true}], $t, 4.5, "s", 1, "A ball flies in an arc from the start point and lands at the orange mark; the red arrow shows its velocity, tilting downward as gravity acts.")
speed = Slider("Throw speed", "m/s", 5, 30, 1, $speed)
watch = Note("Double the speed from 15 to 30 m/s and watch the landing mark: it moves four times farther, not twice.")
reset = ResetButton("Reset", @Reset($t, $speed))`;

export const waveExample = `root = Experiment("Does a wave carry water with it?", "physics", [intro, scene, freq, watch, reset])
intro = Note("A wave carries energy while water particles oscillate around their positions. This simplified diagram shows only vertical motion; in a real surface wave the particles follow approximately circular or elliptical paths, with a small net drift.")
$t = 0
$freq = 0.5
scene = LiveScene("Surface wave, crest moving right", [{kind: "path", points: @Wave(0, 120, 400, 30, 160, 6.283 * $freq * $t), color: "blue", width: 3}, {kind: "line", x1: 200, y1: 70, x2: 200, y2: 170, color: "muted", dashed: true}, {kind: "circle", x: 200, y: 120 - 30 * @Sin(7.854 - 6.283 * $freq * $t), r: 9, color: "orange", fill: true}, {kind: "text", x: 212, y: 64, text: "cork stays on this line", size: 11, color: "orange"}], $t, 8, "s", 1, "A blue sine wave travels to the right while an orange cork moves only up and down along a dashed vertical line.")
freq = Slider("Wave frequency", "Hz", 0.25, 1.5, 0.25, $freq)
watch = Note("Follow the cork: crests race past it, yet it never travels sideways. Raise the frequency and it bobs faster, still in place.")
reset = ResetButton("Reset", @Reset($t, $freq))`;

export const coolingExample = `root = Experiment("Why does coffee stop cooling?", "physics", [intro, scene, room, watch, reset])
intro = Note("In this simplified cooling model the drink starts at 90 °C in every room. A larger temperature difference makes it lose heat faster. As the drink approaches room temperature, the difference and the cooling rate shrink.")
$t = 0
$room = 22
scene = LiveScene("Temperature over 60 minutes, air at the blue line", [{kind: "line", x1: 40, y1: 200, x2: 390, y2: 200, color: "muted"}, {kind: "line", x1: 40, y1: 20, x2: 40, y2: 200, color: "muted"}, {kind: "text", x: 385, y: 215, text: "min", size: 11, anchor: "end", color: "muted"}, {kind: "text", x: 44, y: 30, text: "°C", size: 11, color: "muted"}, {kind: "line", x1: 40, y1: 200 - 1.7 * $room, x2: 390, y2: 200 - 1.7 * $room, color: "blue", dashed: true}, {kind: "text", x: 385, y: 196 - 1.7 * $room, text: "air", size: 11, anchor: "end", color: "blue"}, {kind: "path", points: @Each(@Range(0, 60, 61), x, {x: 40 + 5.5 * x, y: 200 - 1.7 * ($room + (90 - $room) * @Pow(0.5, x / 10))}), color: "orange", width: 3}, {kind: "circle", x: 40 + 5.5 * $t, y: 200 - 1.7 * ($room + (90 - $room) * @Pow(0.5, $t / 10)), r: 7, color: "orange", fill: true}], $t, 60, "min", 4, "An orange curve falls steeply at first and flattens toward the blue room-temperature line; a dot slides along it.")
room = Slider("Room temperature", "°C", 0, 35, 1, $room)
watch = Note("The curve always bends toward the air line, never below it. Move the room temperature and watch the whole curve aim at the new level: cooling is chase, not a countdown.")
reset = ResetButton("Reset", @Reset($t, $room))`;

export const sortingExample = `root = Experiment("Why is bubble sort slow?", "neutral", [intro, scene, watch, reset])
intro = Note("Bubble sort walks through the row again and again, swapping neighbors that are in the wrong order. Each pass pushes one large value to the right end, so a row of n values needs up to n passes of n comparisons each.")
$t = 0
frames = [[5,3,8,1,4],[3,5,8,1,4],[3,5,1,8,4],[3,5,1,4,8],[3,1,5,4,8],[3,1,4,5,8],[1,3,4,5,8]]
scene = LiveScene("Heights are the values; one step per second", @Each([0, 1, 2, 3, 4], i, {kind: "rect", x: 60 + 60 * i, y: 200 - 20 * frames[@Clamp(@Floor($t), 0, 6)][i], w: 40, h: 20 * frames[@Clamp(@Floor($t), 0, 6)][i], color: "blue", fill: true}), $t, 7, "steps", 1, "Five bars swap heights step by step until they rise in a staircase from left to right.")
watch = Note("Scrub the timeline slowly. Count how often two neighbors trade places: the same pairs get compared again and again. That is why doubling the row makes the work grow much faster than twice.")
reset = ResetButton("Reset", @Reset($t))`;

export const waterCycleExample = `root = Experiment("Where does rain come from?", "neutral", [intro, scene, stage, watch, reset])
intro = Note("Rain is one stage of a loop: the Sun evaporates seawater, the vapor cools and condenses into clouds, water falls back as rain, and rivers carry it to the sea again. Nothing in the loop is created or lost.")
$t = 0
$stage = 0
scene = LiveScene("The water cycle - choose a stage below to highlight it", [{kind: "circle", x: 55, y: 42, r: 20, color: "orange", fill: true}, {kind: "rect", x: 0, y: 185, w: 400, h: 55, color: "blue", fill: true, opacity: 0.5}, {kind: "path", points: [{x: 150, y: 185}, {x: 230, y: 80}, {x: 310, y: 185}], closed: true, color: "muted", fill: true, opacity: 0.4}, {kind: "circle", x: 315, y: 45, r: 18, color: "muted", fill: true, opacity: 0.7}, {kind: "circle", x: 340, y: 50, r: 14, color: "muted", fill: true, opacity: 0.7}, {kind: "line", x1: 80, y1: 175, x2: 80, y2: 80, arrow: true, color: "rose", width: 3, opacity: $stage == 0 ? 1 : 0.2}, {kind: "text", x: 88, y: 130, text: "1 evaporation", size: 11, color: "rose", opacity: $stage == 0 ? 1 : 0.35, click: "$stage", clickValue: 0}, {kind: "line", x1: 120, y1: 60, x2: 285, y2: 48, arrow: true, color: "blue", width: 3, opacity: $stage == 1 ? 1 : 0.2}, {kind: "text", x: 170, y: 40, text: "2 condensation", size: 11, color: "blue", opacity: $stage == 1 ? 1 : 0.35, click: "$stage", clickValue: 1}, {kind: "line", x1: 320, y1: 65, x2: 300, y2: 120, arrow: true, color: "teal", width: 3, dashed: true, opacity: $stage == 2 ? 1 : 0.2}, {kind: "line", x1: 335, y1: 68, x2: 315, y2: 125, arrow: true, color: "teal", width: 3, dashed: true, opacity: $stage == 2 ? 1 : 0.2}, {kind: "text", x: 330, y: 105, text: "3 rain", size: 11, color: "teal", opacity: $stage == 2 ? 1 : 0.35, click: "$stage", clickValue: 2}, {kind: "line", x1: 235, y1: 110, x2: 165, y2: 182, arrow: true, color: "purple", width: 3, opacity: $stage == 3 ? 1 : 0.2}, {kind: "text", x: 185, y: 155, text: "4 runoff", size: 11, color: "purple", opacity: $stage == 3 ? 1 : 0.35, click: "$stage", clickValue: 3}], $t, 1, "s", 1, "A labeled diagram of the water cycle: sun, sea, mountain, cloud and four numbered arrows forming a loop.")
stage = Choice("Highlight a stage", ["Evaporation", "Condensation", "Rain", "Runoff to the sea"], $stage)
watch = Note("Sunlight powers evaporation; gravity brings rain and runoff back down. Switch the stages and follow how water returns to the sea.")
reset = ResetButton("Reset", @Reset($t, $stage))`;

export const spreadExample = `root = Experiment("How does infection spread through neighbors?", "neutral", [intro, scene, watch, reset])
intro = Note("In this schematic, each infected person infects their immediate horizontal and vertical neighbors at the next step. There is no recovery or random transmission. A local front spreads outward; this small grid does not model exponential epidemic growth.")
$t = 0
frames = [[0,0,0,0,0,1,0,0,0,0,0,0,0,0,0,0],[0,1,0,0,1,1,1,0,0,1,0,0,0,0,0,0],[1,1,1,0,1,1,1,1,1,1,1,0,0,1,0,0],[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0],[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1]]
scene = LiveScene("A 4x4 crowd, one step per second", @Each(@Range(0, 15, 16), i, {kind: "circle", x: 55 + (i % 4) * 95, y: 45 + @Floor(i / 4) * 55, r: 15, color: frames[@Clamp(@Floor($t), 0, 4)][i] == 0 ? "teal" : "rose", fill: true}), $t, 5, "steps", 1, "Sixteen people in a grid; the infection starts in one person and spreads to neighbors step by step until everyone is affected.")
watch = Note("Scrub the timeline: the total infected counts are 1, 5, 11, 15 and 16. The front reaches the grid edges and runs out of uninfected neighbors. Real outbreaks depend on contact networks, immunity and chance.")
reset = ResetButton("Reset", @Reset($t))`;

export const springExample = `root = Experiment("Why does a spring fight back harder the further you pull?", "physics", [intro, scene, position, watch, reset])
intro = Note("A spring obeys Hooke's law: the force pulling it back is proportional to how far it is stretched. Double the stretch, double the force. Compress it and the force flips direction, pushing the mass away.")
$t = 0
$x = 240
scene = LiveScene("Grab the orange mass and drag it sideways", [{kind: "rect", x: 20, y: 85, w: 16, h: 70, color: "muted", fill: true}, {kind: "path", points: @Wave(38, 120, @Max([24, $x - 56]), 9, @Max([6, ($x - 56) / 4]), 0), color: "teal", width: 2}, {kind: "line", x1: $x - 16, y1: 120, x2: $x - 16 - ($x - 190) * 0.8, y2: 120, arrow: true, color: "rose", width: 3, observe: true}, {kind: "circle", x: $x, y: 120, r: 15, color: "orange", fill: true, dragX: "$x", dragXMin: 95, dragXMax: 385}, {kind: "text", x: 200, y: 40, text: "stretch: " + @Round($x - 190) + " px", size: 13, anchor: "middle", color: "ink"}, {kind: "text", x: 200, y: 60, text: $x > 191 ? "force pulls left, growing with stretch" : ($x < 189 ? "compressed: force pushes right" : "rest position: no force"), size: 11, anchor: "middle", color: "rose"}, {kind: "line", x1: 190, y1: 150, x2: 190, y2: 162, color: "muted", dashed: true}, {kind: "text", x: 190, y: 176, text: "rest", size: 10, anchor: "middle", color: "muted"}], $t, 1, "s", 1, "A spring fixed to a wall with a draggable mass; a red arrow shows the pull-back force growing as you stretch.")
position = Slider("Mass position", "px", 95, 385, 1, $x)
watch = Note("Drag the mass or use the position slider: the red arrow grows in proportion to the stretch. Push it left of the rest mark and the arrow flips — compression pushes instead of pulling. Distances and arrow lengths are schematic.")
reset = ResetButton("Reset", @Reset($t, $x))`;

export const samples = [
  { id: "motion", topic: "physics", discipline: "Motion", title: "Why does a faster throw land farther?", program: projectileExample },
  { id: "signal", topic: "physics", discipline: "Waves", title: "Does a wave carry water with it?", program: waveExample },
  { id: "growth", topic: "physics", discipline: "Heat", title: "Why does coffee stop cooling?", program: coolingExample },
  { id: "sorting", topic: "neutral", discipline: "Algorithms", title: "Why is bubble sort slow?", program: sortingExample },
  { id: "cycle", topic: "neutral", discipline: "Diagrams", title: "Where does rain come from?", program: waterCycleExample },
  { id: "spread", topic: "neutral", discipline: "Grids", title: "How does infection spread through neighbors?", program: spreadExample },
  { id: "spring", topic: "physics", discipline: "Direct manipulation", title: "Why does a spring fight back harder the further you pull?", program: springExample },
] as const;
