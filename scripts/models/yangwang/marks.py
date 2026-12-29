"""Points on the right half of the car (x > 0), and where they are in photos of a real one.

No photo is part of this project, and nothing of one is in the model: they were looked at to measure the car. All are on
Wikimedia Commons, and were measured in copies 1,527 pixels wide:

    S   2024 Yangwang U9 side view.png, and F: 2024 Yangwang U9 front view 02.png, by Andra Febrian, CC BY 3.0
    A1  2024 Yangwang U9 (94012).jpg, A2: (30643), R2: (36660), B2: (34945), by Calreyn88, CC BY-SA 4.0
    R1  Yangwang U9 JMS 2025 rear.jpg, by TTTNIS, CC0

A name with '~' is the same point on the other side of the car from the one the photo shows.
"""
# near side in the photo: +1 right half, -1 left half
SIDE = dict(S=1, A1=1, R1=1, A2=-1, R2=-1, F=1, B2=-1)   # F: the car's right half is on the left of the picture
M = {}
def crop(photo, x0, y0, k):
    def put(name, x, y): M.setdefault(name, {})[photo] = (x0 + x / k, y0 + y / k)
    return put
s1, s2, s3 = crop('S', 0, 180, 2.6), crop('S', 480, 200, 2.6), crop('S', 980, 260, 2.6)
a1, b1 = crop('A1', 780, 220, 2.3), crop('A1', 150, 100, 2.1)
a2, b2 = crop('A2', 190, 130, 2.2), crop('A2', 740, 110, 2.0)
f = crop('F', 340, 130, 3)
r1, q1 = crop('R1', 60, 80, 2), crop('R1', 600, 110, 1.8)
r2, q2 = crop('R2', 640, 190, 2.6), crop('R2', 310, 200, 1.8)

s3('hubF', 661, 655); b1('hubF', 1190, 897); b2('hubF', 257, 830); q1('hubF', 1402, 540); q2('hubF', 70, 425)
s1('hubR', 826, 870); b1('hubR', 155, 555); b2('hubR', 1180, 588); q1('hubR', 557, 815); q2('hubR', 552, 530)
s3('dfBot', 368, 517); b1('dfBot', 975, 712); b2('dfBot', 435, 682)
s3('dfTop', 130, 250); b1('dfTop', 945, 440); b2('dfTop', 440, 447)
s3('stripF', 260, 442); b1('stripF', 922, 622); b2('stripF', 478, 602); q1('stripF', 1322, 425); q2('stripF', 133, 353)
s1('stripA', 985, 562); b1('stripA', 188, 375); b2('stripA', 1155, 403); q1('stripA', 685, 495); q2('stripA', 490, 345)
s1('stripB', 705, 537); q1('stripB', 515, 510); q2('stripB', 572, 337); b2('stripB', 1243, 373)
s1('stripR', 415, 505); q1('stripR', 268, 500); r2('stripR', 150, 487)
s2('stripD', 440, 540); b1('stripD', 425, 455); b2('stripD', 925, 462); q1('stripD', 975, 462); q2('stripD', 342, 345)
s2('winRL', 518, 320); b1('winRL', 580, 290); b2('winRL', 770, 300); q1('winRL', 873, 265)
s2('winRT', 462, 155); b1('winRT', 612, 150); b2('winRT', 735, 165); q1('winRT', 798, 125)
s3('winFL', 320, 235); b1('winFL', 1095, 438); b2('winFL', 340, 425)
b1('divB', 910, 415); b2('divB', 487, 415); b1('divT', 935, 250); b2('divT', 462, 250)
s2('sailT', 383, 142); b1('sailT', 583, 133); b2('sailT', 768, 148); q1('sailT', 757, 113); q2('sailT', 487, 125)
s2('sailB', 30, 288); b1('sailB', 368, 237); b2('sailB', 983, 255); q1('sailB', 707, 250)
s1('portRT', 1025, 355); q1('portRT', 658, 297); b1('portRT', 218, 240); b2('portRT', 1118, 260)
s1('portFT', 1190, 365); q1('portFT', 725, 293); b1('portFT', 272, 245); b2('portFT', 1068, 268)
s1('portFB', 1262, 492); q1('portFB', 803, 410); b1('portFB', 274, 345); b2('portFB', 1068, 368)
s1('portRB', 1100, 485); q1('portRB', 735, 415); b1('portRB', 225, 330); b2('portRB', 1120, 350)
s2('triF', 622, 815); b1('triF', 512, 675); b2('triF', 837, 682)
s2('triR', 68, 880); b1('triR', 295, 642); b2('triR', 1040, 668)
s2('triT', 310, 548); b1('triT', 375, 447); b2('triT', 968, 460); q1('triT', 948, 475)
s2('yF', 553, 562); b1('yF', 468, 473); b2('yF', 880, 490); q1('yF', 1015, 465)
s2('recT', 1325, 600); b2('recT', 572, 590); q1('recT', 1255, 440)
s3('recB', 160, 752); b2('recB', 517, 850); q1('recB', 1280, 628)
s3('sillFB', 373, 828); b1('sillFB', 995, 992); b2('sillFB', 420, 945)
s3('sillFT', 360, 782); b1('sillFT', 993, 945); b2('sillFT', 425, 895)
s1('kickT', 1165, 905); b1('kickT', 232, 617); b2('kickT', 1105, 640); q2('kickT', 440, 530); q1('kickT', 765, 780)
s3('archF', 985, 752); a1('archF', 92, 878); a2('archF', 1310, 1000)
s3('lampT', 1015, 330); a1('lampT', 185, 425); a2('lampT', 1230, 600); f('lampT', 140, 578)
a1('lampI', 965, 660); a2('lampI', 530, 800); f('lampI', 810, 870); a2('lampI~', 135, 738)
a1('lampB', 765, 885); a2('lampB', 720, 995); f('lampB', 485, 1130)
a1('lampBI', 830, 838); a2('lampBI', 640, 968); f('lampBI', 620, 1090)
a1('tongue', 318, 590); a2('tongue', 1108, 745); f('tongue', 190, 790)
a1('hoodC', 885, 583); a2('hoodC', 597, 738); f('hoodC', 805, 790); a1('hoodC~', 1218, 500); a2('hoodC~', 195, 680)
a1('badgeF', 1180, 615); a2('badgeF', 295, 775); f('badgeF', 1257, 875)
a1('lipC', 885, 852); a2('lipC', 600, 968); f('lipC', 668, 1105)
a1('sens1', 558, 690); a2('sens1', 910, 827); f('sens1', 330, 885)
a1('sens2', 1096, 758); a2('sens2', 418, 889); f('sens2', 880, 995)
a1('sensS', 95, 650); a2('sensS', 1302, 803)
a1('cutL', 240, 615); a2('cutL', 1192, 768); f('cutL', 95, 797); s3('cutL', 1098, 472)
a1('cutA', 52, 570); a2('cutA', 1345, 732); s3('cutA', 1000, 468)
a1('lowR', 185, 922); a2('lowR', 1222, 1035)
s3('splT', 1000, 715); a2('splT', 1310, 1008)
s3('splB', 987, 820); a1('splB', 50, 990); a2('splB', 1330, 1110)
a1('splL', 790, 1055); a2('splL', 712, 1148); f('splL', 485, 1342)
b1('wsB', 1158, 440); b2('wsB', 270, 420); a1('wsB~', 690, 150); a2('wsB~', 590, 368); f('wsB', 370, 425)
b1('wsT', 945, 148); b2('wsT', 437, 155); f('wsT', 610, 160)
r1('tailT', 1410, 505); r2('tailT', 130, 405); s1('tailT', 480, 425)
r1('tailB', 1375, 612); r2('tailB', 160, 505); s1('tailB', 400, 520)
r1('badgeR', 500, 485); r2('badgeR', 878, 412)
r1('segT', 1050, 465); r2('segT', 388, 370); r1('segB', 1010, 625); r2('segB', 410, 485)
r1('tailC~', 288, 480); r2('tailC~', 1190, 460)
r1('lipR~', 318, 378); r2('lipR~', 1160, 367)
r1('panI', 685, 765); r2('panI', 690, 615)
r1('bumB', 1470, 1038); r2('bumB', 85, 812); s1('bumB', 475, 865)
r1('difB', 1478, 1215); r2('difB', 80, 962); s1('difB', 510, 1030)
r1('fin1', 675, 850); r2('fin1', 700, 690); r1('fin2', 985, 965); r2('fin2', 440, 755)
r1('difI', 510, 805); r2('difI', 855, 655)
r1('sensR', 1488, 840); s1('sensR', 480, 697)
s1('epRT', 58, 85); r1('epRT', 1100, 70); r2('epRT', 278, 75)
s1('epFT', 430, 95); r1('epFT', 1465, 135); r2('epFT', 82, 120)
s1('epFB', 505, 200); r1('epFB', 1510, 240); r2('epFB', 55, 215)
s1('epB', 285, 245); r1('epB', 1330, 303); r2('epB', 165, 247)
c2, d2 = crop('B2', 300, 120, 2.3), crop('B2', 700, 100, 2.4)
for n, x, y in (('lampT',1283,592),('lampI',590,822),('lampI~',153,745),('lampB',815,1020),('lampBI',735,985),('lipC',683,995),('tongue',1180,735),('hoodC',650,755),('hoodC~',198,688),
    ('badgeF',327,797),('sens1',988,839),('sens2',480,922),('cutL',1258,763),('cutA',1388,720),('wsB~',517,345),('splL',800,1172),('lowR',1290,1035)): c2(n, x, y)
for n, x, y in (('hubF',578,925),('hubR',1190,552),('wsB',548,462),('winFL',605,458),('stripF',763,632),('dfBot',722,725),('sailT',866,152),('sailB',1042,247),
    ('triF',972,685),('triR',1108,640)): d2(n, x, y)
CENTER = {'badgeF', 'badgeR'}
s2('roof', 700, 71); s3('tip', 1292, 550); f('tip', 1260, 985); s1('stern', 232, 775)
CENTER |= {'roof', 'tip'}
