import sys
from PIL import Image
PAL = {'N': (8, 30, 92), 'D': (14, 62, 172), 'B': (24, 96, 216), 'L': (88, 142, 242), 'P': (190, 212, 252), 'W': (255, 255, 255), 'K': (6, 18, 54), 'Y': (242, 184, 56), 'O': (214, 140, 30), 'T': (88, 64, 48), 't': (120, 90, 66)}
W_, H_ = 32, 24
g = [['.'] * W_ for _ in range(H_)]
def rect(x0, y0, x1, y1, c):
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1): g[y][x] = c
def px(pts, c):
    for x, y in pts: g[y][x] = c
# body silhouette (like the reference: flat-topped head, stepped back, long level tail)
rect(16, 1, 25, 8, 'B')            # head
rect(13, 7, 25, 15, 'B')           # chest / body
rect(10, 9, 12, 15, 'B')           # back step
rect(6, 10, 9, 15, 'B')            # back step
rect(1, 12, 5, 15, 'B')            # tail
rect(14, 16, 23, 16, 'B'); rect(16, 17, 21, 17, 'B')   # belly curve
# head detail: dark cap, pale face and throat
rect(16, 1, 25, 2, 'D'); px([(16, 3), (17, 3)], 'D')
rect(20, 4, 25, 9, 'P'); rect(19, 6, 19, 8, 'P')
px([(19, 4), (19, 5)], 'L')
# eye with highlight, and the kestrel's dark "tear" stripe under it
px([(21, 4), (22, 4), (21, 5)], 'K'); px([(22, 5)], 'K'); px([(21, 4)], 'W')
px([(21, 6), (21, 7), (20, 8)], 'K')
# hooked beak with a yellow cere
px([(26, 4), (26, 5)], 'Y'); px([(27, 4), (27, 5), (28, 5), (28, 6)], 'K'); px([(27, 6)], 'D')
# pale spotted chest
rect(20, 10, 25, 15, 'P'); rect(18, 13, 23, 16, 'P'); rect(19, 17, 21, 17, 'P')
px([(22, 11), (24, 12), (21, 13), (23, 14), (20, 15), (22, 16)], 'L')
# folded wing: dark feathers with lighter edges
rect(9, 9, 18, 14, 'D')
for x in range(9, 19, 3): px([(x, 10), (x + 1, 12), (x, 14)], 'L')
px([(19, 10), (19, 11), (18, 9)], 'D')
rect(6, 13, 9, 15, 'D')
# tail with bands
rect(1, 12, 6, 15, 'B'); px([(2, 12), (2, 13), (2, 14), (2, 15), (5, 12), (5, 13), (5, 14), (5, 15)], 'D')
px([(1, 13), (1, 14)], 'L')
# outline: every empty pixel touching the bird
fill = {(x, y) for y in range(H_) for x in range(W_) if g[y][x] != '.'}
for x, y in fill:
    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        nx, ny = x + dx, y + dy
        if 0 <= nx < W_ and 0 <= ny < H_ and g[ny][nx] == '.': g[ny][nx] = 'N'
# legs, talons and the branch (drawn after the outline)
for lx in (16, 20):
    rect(lx, 18, lx, 20, 'Y'); px([(lx - 1, 21), (lx + 1, 21), (lx, 21)], 'O')
rect(5, 22, 27, 22, 'T'); rect(7, 23, 25, 23, 't'); px([(4, 22)], 't')
def render(scale, pad, out, bg):
    im = Image.new('RGBA', ((W_ + pad * 2) * scale, (H_ + pad * 2) * scale), bg)
    for y in range(H_):
        for x in range(W_):
            c = g[y][x]
            if c in PAL:
                im.paste(PAL[c] + (255,), ((x + pad) * scale, (y + pad) * scale, (x + pad + 1) * scale, (y + pad + 1) * scale))
    im.save(out)
render(int(sys.argv[2]), 3, sys.argv[1], (250, 250, 250, 255))
if len(sys.argv) > 3: render(int(sys.argv[2]), 1, sys.argv[3], (0, 0, 0, 0))
print('\n'.join(''.join(r) for r in g))
