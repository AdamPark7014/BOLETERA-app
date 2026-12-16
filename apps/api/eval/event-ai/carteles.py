"""Genera los carteles de prueba de casos.json (todo inventado). Uso: python carteles.py <carpeta de salida>"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

OUT = Path(sys.argv[1] if len(sys.argv) > 1 else '.')
OUT.mkdir(parents=True, exist_ok=True)


def font(size, bold=True):
    name = 'arialbd.ttf' if bold else 'arial.ttf'
    try:
        return ImageFont.truetype(f'C:/Windows/Fonts/{name}', size)
    except OSError:
        return ImageFont.load_default()


def poster(name, bg, lines, size=(900, 1200)):
    im = Image.new('RGB', size, bg)
    d = ImageDraw.Draw(im)
    for x, y, text, s, color, bold in lines:
        d.text((x, y), text, fill=color, font=font(s, bold))
    im.save(OUT / name)


W, G, B = 'white', (255, 214, 102), 'black'
poster('03.png', (120, 20, 60), [
    (60, 250, 'SONORA DINAMITA', 90, W, True), (60, 380, 'Gira 2027', 60, W, True),
    (60, 600, 'SÁBADO 6 DE MARZO', 56, W, True), (60, 680, 'TEATRO DEGOLLADO · 20:30 HRS', 44, W, True),
    (60, 860, 'PLATEA $950   ·   GALERÍA $420', 46, G, True), (60, 1000, 'Puertas 19:00', 36, W, False)])
poster('04.png', (245, 240, 230), [
    (60, 120, 'RICARDO PERALTA', 84, B, True), (60, 230, '«Ya ni modo» · stand-up', 48, (90, 90, 90), False),
    (60, 520, 'SÁB 23 ENE · 8 PM', 60, B, True), (60, 610, 'Auditorio GNP Seguros', 48, B, False),
    (60, 820, 'Preferente $750 | General $480', 44, (200, 40, 40), True), (60, 920, 'Solo mayores de 18 años', 36, B, False)])
poster('05.png', (20, 30, 80), [
    (60, 80, 'FESTIVAL EQUINOCCIO', 80, G, True), (60, 200, 'SÁBADO 10 DE ABRIL 2027 · DESDE LAS 14:00', 34, W, True),
    (60, 330, 'CAFÉ TACVBA', 70, W, True), (60, 420, 'ZOÉ', 70, W, True),
    (60, 510, 'LITTLE JESUS', 50, W, False), (60, 575, 'DANIEL, ME ESTÁS MATANDO', 42, W, False),
    (60, 800, 'ARENA CIUDAD DE MÉXICO', 48, W, True), (60, 900, 'GENERAL $1,290 · VIP $2,890', 46, G, True)])
poster('06.png', (30, 30, 30), [
    (60, 150, 'LA CASA DE', 70, W, True), (60, 240, 'BERNARDA ALBA', 90, W, True),
    (60, 360, 'de Federico García Lorca', 40, (200, 200, 200), False),
    (60, 600, 'Sábado 27 de febrero', 52, W, True), (60, 670, 'Funciones 18:00 y 21:00 h', 48, G, True),
    (60, 760, 'Teatro Degollado', 46, W, False), (60, 900, 'Luneta $680 · Anfiteatro $350', 44, W, True)])
poster('07.png', (10, 10, 10), [
    (60, 120, 'SIDDHARTHA', 100, W, True), (60, 250, 'GIRA MEMORIA 2027', 52, G, True),
    (60, 520, '08 MAY · ARENA MONTERREY', 50, W, True), (60, 600, '15 MAY · AUDITORIO METROPOLITANO', 44, W, True),
    (60, 680, '22 MAY · ARENA CIUDAD DE MÉXICO', 46, W, True), (60, 820, 'Todas las fechas 21:00 h', 40, W, False),
    (60, 900, 'General desde $590', 40, G, True)])
poster('08.png', (60, 25, 10), [
    (60, 150, 'CARÍN LEÓN', 100, W, True), (60, 400, '12 DE JUNIO · 21:00', 60, W, True),
    (60, 490, 'AUDITORIO METROPOLITANO', 48, W, False),
    (60, 680, 'PREVENTA BANAMEX 10 Y 11 DE FEBRERO', 38, G, True), (60, 740, 'Venta general 12 de febrero', 36, W, False),
    (60, 880, 'VIP $1,500 · GENERAL $700', 50, W, True), (60, 960, 'Precios más cargos por servicio', 30, (200, 200, 200), False)])
poster('09.png', (255, 230, 120), [
    (60, 120, 'LOS DINOSAURIOS', 80, (40, 90, 40), True), (60, 210, 'MUSICAL PARA TODA LA FAMILIA', 44, (40, 90, 40), True),
    (60, 500, 'Domingo 10 de enero · 12:00', 52, B, True), (60, 580, 'Auditorio GNP Seguros', 46, B, False),
    (60, 760, 'Niños $250 · Adultos $350', 50, (180, 40, 40), True), (60, 840, 'Menores de 2 años no pagan', 34, B, False)])
poster('12.png', (40, 0, 60), [
    (60, 150, 'BANDA MS', 110, W, True), (60, 450, 'SÁBADO 19 DE SEPTIEMBRE', 56, W, True),
    (60, 530, 'ARENA CIUDAD DE MÉXICO · 21:00', 44, W, False), (60, 760, 'PLATINO $3,200 · GENERAL $1,100', 46, G, True)])
print('carteles en', OUT)
