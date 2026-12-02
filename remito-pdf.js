/* Remito de Aura Minipiscinas — generador ÚNICO del PDF.
   Lo usan los dos lados, así el remito es siempre el mismo:
     - api/enviar-remito.js (servidor): el que va adjunto en los correos
       (venta nueva, reenvíos y comprobante de cobro).
     - index.html (navegador): "Ver remito / comprobante" desde la venta.
   Este archivo solo DIBUJA: no lee la base ni cambia nada. Recibe los datos
   ya armados (ver `datosRemito`) y devuelve un documento jsPDF.

   Formato: A4 vertical, márgenes de 14 mm, ancho útil 182 mm, letra
   incorporada (Liberation Sans), texto seleccionable. */
import { FUENTE_REGULAR, FUENTE_BOLD, LOGO, QR_MATRIZ } from './remito-recursos.js';

const A4_W = 210, A4_H = 297;
const M = 14;                 // margen de seguridad en los cuatro lados
const CW = A4_W - 2 * M;      // 182 mm de ancho útil
const PT = 0.3528;            // 1 punto tipográfico en mm
const FUENTE = 'LiberationSans';
const GRIS_CAB = [227, 227, 227];
const GRIS_LINEA = [154, 154, 154];

/* ---------- utilidades (exportadas para poder probarlas) ---------- */
export function montoAR(n) {
  const v = Number(n || 0);
  const s = Math.abs(v).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (v < 0 ? '−' : '') + s;
}
export function pesos(n) {
  const v = Number(n || 0);
  return (v < 0 ? '−' : '') + '$ ' + montoAR(Math.abs(v));
}
function cantidadTxt(c) {
  const n = Number(c || 0);
  return Number.isInteger(n) ? String(n) : montoAR(n);
}

/* Fecha guardada en la base (AAAA-MM-DD o ISO) → DD/MM/AAAA */
export function fechaDDMMAAAA(f) {
  if (!f) return '';
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(f)) return f;
  const m = String(f).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(f);
}

/* Código interno DDMMNN: día y mes de emisión + últimos 2 dígitos del remito.
   Siempre texto, para no perder los ceros iniciales (06/10 y 1727 → "061027"). */
export function codigoInterno(fecha, nro) {
  const f = fechaDDMMAAAA(fecha);
  const m = f.match(/^(\d{2})\/(\d{2})\//);
  if (!m) return '';
  const nn = String(Math.abs(parseInt(nro, 10) || 0) % 100).padStart(2, '0');
  return `${m[1]}${m[2]}${nn}`;
}

/* Remito_Aura_[numero]_[cliente].pdf, sin acentos ni símbolos raros */
export function nombreArchivoRemito(nro, cliente) {
  const limpio = String(cliente || 'Cliente')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'Cliente';
  return `Remito_Aura_${nro}_${limpio}.pdf`;
}

/* Descripción del renglón. Los ítems con precio 0 son bonificaciones: en el
   catálogo suelen llamarse "Bonificación Luz LED"; en el remito se leen
   "Luz LED (bonificación)". El nombre guardado en la venta no se toca. */
export function descripcionItem(nombre, precio) {
  let n = String(nombre || '').trim().replace(/\s+/g, ' ');
  if (Number(precio) > 0) return n;
  if (/bonificad|bonificaci/i.test(n) && !/^bonificaci[oó]n\s+/i.test(n)) return n;
  n = n.replace(/^bonificaci[oó]n\s+(de\s+)?/i, '');
  n = n.charAt(0).toUpperCase() + n.slice(1);
  return `${n} (bonificación)`;
}

/* Arma el objeto de datos del remito a partir de una venta del sistema.
   Lo usan el servidor y el navegador para que los dos remitos coincidan.
   - venta: { nro, fecha, cliente, localidad, provincia, vendedor, total, iva,
              factura, saldo, items:[{nombre, precio, cant}] }
   - cliente: { dni, telefono, domicilio, localidad, provincia }  */
export function datosRemito(venta, cliente) {
  const c = cliente || {};
  const factura = venta.factura === true;
  const subtotal = Number(venta.total || 0);
  const iva = factura ? Number(venta.iva || 0) : 0;
  const importeTotal = subtotal + iva;
  const saldo = Number(venta.saldo || 0);
  // La venta guarda la localidad como "Casilda (Santa Fe)"; preferimos la del cliente.
  let localidad = c.localidad || '', provincia = c.provincia || '';
  if (!localidad && venta.localidad) {
    const mm = String(venta.localidad).match(/^(.*?)\s*\(([^)]*)\)\s*$/);
    localidad = mm ? mm[1] : venta.localidad;
    if (!provincia) provincia = (mm && mm[2]) || venta.provincia || '';
  }
  if (!provincia) provincia = venta.provincia || '';
  return {
    nro: venta.nro,
    fecha: fechaDDMMAAAA(venta.fecha),
    // En el remito el vendedor va solo con su nombre: "Paola Re" → "Paola"
    vendedor: String(venta.vendedor || '').trim().split(/\s+/)[0] || '',
    cliente: venta.cliente || '',
    dni: c.dni || '',
    telefono: c.telefono || '',
    condicionIva: 'Consumidor Final',
    domicilio: c.domicilio || '',
    localidad, provincia,
    factura,
    items: (venta.items || []).map(i => ({ nombre: i.nombre, precio: Number(i.precio || 0), cant: Number(i.cant || 0) })),
    subtotal, iva, importeTotal,
    recibido: importeTotal - saldo,
    saldo
  };
}

/* ---------- dibujo ---------- */
function prepararFuentes(doc) {
  doc.addFileToVFS('LiberationSans-Regular.ttf', FUENTE_REGULAR);
  doc.addFont('LiberationSans-Regular.ttf', FUENTE, 'normal');
  doc.addFileToVFS('LiberationSans-Bold.ttf', FUENTE_BOLD);
  doc.addFont('LiberationSans-Bold.ttf', FUENTE, 'bold');
}
function letra(doc, estilo, tam) { doc.setFont(FUENTE, estilo); doc.setFontSize(tam); }

function dibujarLogo(doc, x, y, ancho) {
  const k = ancho / LOGO.ancho;
  doc.setFillColor(...LOGO.color);
  for (const trazo of LOGO.trazos) {
    for (const c of trazo) {
      const p = c.slice(1).map((v, i) => (i % 2 === 0 ? x : y) + v * k);
      if (c[0] === 'M') doc.moveTo(p[0], p[1]);
      else if (c[0] === 'L') doc.lineTo(p[0], p[1]);
      else if (c[0] === 'C') doc.curveTo(p[0], p[1], p[2], p[3], p[4], p[5]);
      else if (c[0] === 'Z') doc.close();
    }
    doc.fill();
  }
  doc.setFillColor(255, 255, 255);
  return LOGO.alto * k;
}

function dibujarQR(doc, x, y, lado) {
  const n = QR_MATRIZ.length, quieta = 3;
  const celda = lado / (n + 2 * quieta);
  doc.setFillColor(255, 255, 255); doc.rect(x, y, lado, lado, 'F');
  doc.setFillColor(0, 0, 0);
  QR_MATRIZ.forEach((fila, r) => {
    for (let k = 0; k < n; k++) {
      if (fila[k] === '1') {
        // tramos horizontales seguidos en un solo rectángulo: el QR queda más limpio
        let largo = 1; while (k + largo < n && fila[k + largo] === '1') largo++;
        doc.rect(x + (quieta + k) * celda, y + (quieta + r) * celda, largo * celda + 0.01, celda + 0.01, 'F');
        k += largo - 1;
      }
    }
  });
}

const COLS = [
  { t: 'Producto / Servicio', w: 84, al: 'left' },
  { t: 'Cant.', w: 16, al: 'center' },
  { t: 'U. medida', w: 22, al: 'center' },
  { t: 'Precio unit.', w: 30, al: 'right' },
  { t: 'Subtotal', w: 30, al: 'right' }
];
const PADX = 2.5;

function textoCol(doc, s, x, w, y, al) {
  if (al === 'left') doc.text(s, x + PADX, y);
  else if (al === 'right') doc.text(s, x + w - PADX, y, { align: 'right' });
  else doc.text(s, x + w / 2, y, { align: 'center' });
}

export function construirRemito(jsPDF, d) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true, putOnlyUsedFonts: true });
  prepararFuentes(doc);
  const cod = codigoInterno(d.fecha, d.nro);
  doc.setProperties({
    title: `Remito N.º ${d.nro} — ${d.cliente}`,
    subject: 'Remito', author: 'Aura Minipiscinas', creator: 'Sistema de Gestión de Aura'
  });
  doc.setTextColor(0, 0, 0); doc.setDrawColor(0, 0, 0);

  /* --- bloques --- */
  const franjaOriginal = top => {
    doc.setLineWidth(0.3); doc.rect(M, top, CW, 8);
    letra(doc, 'bold', 10.5); doc.text('ORIGINAL', A4_W / 2, top + 5.4, { align: 'center' });
    return top + 8;
  };

  const encabezado = top => {
    const h = 28;
    doc.setLineWidth(0.3); doc.rect(M, top, CW, h);
    const lw = 52, lh = LOGO.alto * lw / LOGO.ancho;
    dibujarLogo(doc, M + 7, top + (h - lh) / 2, lw);
    const bw = 24, bh = 17, bx = A4_W / 2 - bw / 2;
    doc.setFillColor(255, 255, 255); doc.rect(bx, top, bw, bh, 'FD');
    letra(doc, 'bold', 20); doc.text('R', A4_W / 2, top + 9.2, { align: 'center' });
    letra(doc, 'bold', 8); doc.text(`Cod. ${cod}`, A4_W / 2, top + 14, { align: 'center' });
    const xr = M + CW - 6;
    letra(doc, 'bold', 16); doc.text(`REMITO N.º ${d.nro}`, xr, top + 10, { align: 'right' });
    letra(doc, 'normal', 10);
    doc.text(`Fecha de emisión  ${d.fecha}`, xr, top + 17, { align: 'right' });
    if (d.vendedor) doc.text(`Vendedor  ${d.vendedor}`, xr, top + 22.5, { align: 'right' });
    return top + h;
  };

  const encabezadoContinuacion = top => {
    const h = 12;
    doc.setLineWidth(0.3); doc.rect(M, top, CW, h);
    dibujarLogo(doc, M + 5, top + 3.5, 22);
    letra(doc, 'bold', 11);
    const ident = `REMITO N.º ${d.nro}  ·  Cod. ${cod}`;
    doc.text(ident, M + 32, top + 7.5);
    const libre = CW - 32 - doc.getTextWidth(ident) - 10;
    letra(doc, 'normal', 9);
    let der = `${d.fecha}  ·  ${d.cliente}`;
    while (der.length > 12 && doc.getTextWidth(der) > libre) der = der.slice(0, -2);
    if (der !== `${d.fecha}  ·  ${d.cliente}`) der = der.trimEnd() + '…';
    doc.text(der, M + CW - 5, top + 7.5, { align: 'right' });
    return top + h;
  };

  // Datos de entrega: solo se muestran los campos que tienen dato
  const filasEntrega = () => {
    const izq = [], der = [];
    const doc_ = String(d.dni || '').trim();
    if (doc_ && doc_ !== '0') {
      const soloNum = doc_.replace(/\D/g, '');
      izq.push(['bold', `${soloNum.length === 11 ? 'CUIT' : 'DNI'}  ${doc_}`]);
    }
    if (d.condicionIva) { izq.push(['label', 'Condición frente al IVA']); izq.push(['text', d.condicionIva]); }
    if (d.telefono) izq.push(['text', `Teléfono  ${d.telefono}`]);
    der.push(['bold', `Destinatario  ${d.cliente}`]);
    if (d.domicilio) { der.push(['label', 'Domicilio de entrega']); der.push(['text', d.domicilio]); }
    let loc = [d.localidad, d.provincia].filter(Boolean).join(', ');
    if (d.cp) loc = loc ? `${loc} (CP ${d.cp})` : `CP ${d.cp}`;
    if (loc) der.push(['text', loc]);
    return { izq, der };
  };
  const leyendaIva = d.factura ? 'Los precios indicados son sin IVA. El IVA se detalla en el resumen.' : '';
  const PASO = 5.6;
  const ANCHO_IZQ = 66, X_DER = M + 76, ANCHO_DER = CW - 76 - 5;
  // Recorre los datos; si `dibujar` es falso solo mide. Los textos largos bajan de renglón.
  const columnasEntrega = (top, dibujar) => {
    const { izq, der } = filasEntrega();
    let maxY = 0;
    for (const [x, w, items] of [[M + 5, ANCHO_IZQ, izq], [X_DER, ANCHO_DER, der]]) {
      let yy = top;
      for (const [tipo, txt] of items) {
        letra(doc, tipo === 'text' ? 'normal' : 'bold', tipo === 'bold' ? 10.5 : tipo === 'label' ? 9 : 10);
        const lineas = doc.splitTextToSize(txt, w);
        lineas.forEach((l, j) => { if (dibujar) doc.text(l, x, yy + j * 4.6); });
        yy += PASO + (lineas.length - 1) * 4.6;
      }
      maxY = Math.max(maxY, yy - top);
    }
    return maxY;
  };
  const altoEntrega = () => 5 + 7 + columnasEntrega(0, false) + (leyendaIva ? 6 : 0) + 3.5;
  const datosEntrega = top => {
    const h = altoEntrega();
    doc.setLineWidth(0.3); doc.rect(M, top, CW, h);
    letra(doc, 'bold', 10.5); doc.text('DATOS DE ENTREGA', M + 5, top + 8.5);
    columnasEntrega(top + 15.5, true);
    if (leyendaIva) {
      letra(doc, 'normal', 9); doc.setTextColor(51, 51, 51);
      doc.text(leyendaIva, M + 5, top + h - 4);
      doc.setTextColor(0, 0, 0);
    }
    return top + h;
  };

  const tituloTabla = top => {
    letra(doc, 'bold', 11); doc.text('DETALLE DE PRODUCTOS Y SERVICIOS', M, top + 4);
    return top + 7;
  };
  const cabeceraTabla = top => {
    doc.setFillColor(...GRIS_CAB); doc.rect(M, top, CW, 8, 'F');
    letra(doc, 'bold', 9.5);
    let x = M; for (const c of COLS) { textoCol(doc, c.t, x, c.w, top + 5.3, c.al); x += c.w; }
    return top + 8;
  };
  const LINEA_TXT = 10 * 1.25 * PT;  // interlineado de la descripción (10 pt)
  const renglonInfo = it => {
    letra(doc, 'normal', 10);
    const lineas = doc.splitTextToSize(descripcionItem(it.nombre, it.precio), COLS[0].w - 2 * PADX);
    return { lineas, h: Math.max(8.5, lineas.length * LINEA_TXT + 4.6) };
  };
  const renglon = (top, it) => {
    const { lineas, h } = renglonInfo(it);
    letra(doc, 'normal', 10);
    const y1 = top + 5.6;
    doc.text(lineas, M + PADX, y1, { lineHeightFactor: 1.25 });
    const vals = [cantidadTxt(it.cant), 'Unidad', montoAR(it.precio), montoAR(it.precio * it.cant)];
    let x = M + COLS[0].w;
    COLS.slice(1).forEach((c, i) => { textoCol(doc, vals[i], x, c.w, y1, c.al); x += c.w; });
    doc.setDrawColor(...GRIS_LINEA); doc.setLineWidth(0.18);
    doc.line(M, top + h, M + CW, top + h);
    doc.setDrawColor(0, 0, 0);
    return top + h;
  };

  /* Resumen de importes. Venta sin IVA: el saldo es "Saldo pendiente efectivo".
     Venta con IVA sumado: renglón de IVA y "Saldo pendiente". */
  const filasResumen = () => {
    const f = [['Subtotal', pesos(d.subtotal), false]];
    if (d.factura) f.push(['IVA 21 %', pesos(d.iva), false]);
    f.push(['Importe total', pesos(d.importeTotal), true]);
    f.push(['Total recibido', pesos(d.recibido), true]);
    f.push([d.factura ? 'Saldo pendiente' : 'Saldo pendiente efectivo', pesos(d.saldo), true]);
    return f;
  };
  const FILA = 6.6;
  const altoResumen = () => filasResumen().length * FILA + 6 + 6;
  const resumen = top => {
    top += 4;
    const f = filasResumen(), w = 92, x = M + CW - w, h = f.length * FILA + 6;
    doc.setLineWidth(0.3); doc.rect(x, top, w, h);
    let yy = top + 3;
    for (const [lab, val, negrita] of f) {
      if (lab === 'Importe total' || lab.startsWith('Saldo pendiente')) {
        doc.setDrawColor(...GRIS_LINEA); doc.setLineWidth(0.18);
        doc.line(x + 4, yy + 0.4, x + w - 4, yy + 0.4); doc.setDrawColor(0, 0, 0);
      }
      letra(doc, negrita ? 'bold' : 'normal', negrita ? 10.5 : 10);
      doc.text(lab, x + 4, yy + 4.6);
      doc.text(val, x + w - 4, yy + 4.6, { align: 'right' });
      yy += FILA;
    }
    const piezas = d.items.reduce((a, i) => a + (Number(i.cant) || 0), 0);
    letra(doc, 'normal', 10);
    doc.text(`Total de piezas  ${cantidadTxt(piezas)}`, M + 2.5, top + 7.6);
    return top + h;
  };

  const QR = 25;
  const ALTO_PIE = QR + 6;
  const pie = (pag, total) => {
    dibujarQR(doc, M + CW - QR, A4_H - M - QR, QR);
    doc.setDrawColor(...GRIS_LINEA); doc.setLineWidth(0.18);
    doc.line(M, A4_H - M - QR - 3, M + CW, A4_H - M - QR - 3); doc.setDrawColor(0, 0, 0);
    letra(doc, 'normal', 8); doc.text('Documento no válido como factura', M, A4_H - M - 1);
    letra(doc, 'normal', 9); doc.text(`Pág. ${pag}/${total}`, A4_W / 2, A4_H - M - 1, { align: 'center' });
  };

  /* --- reparto en páginas: cada renglón entero, el resumen nunca se corta --- */
  const limite = A4_H - M - ALTO_PIE;
  const inicioP1 = M + 8 + 2 + 28 + 4 + altoEntrega() + 6 + 7 + 8;
  const inicioPn = M + 8 + 2 + 12 + 6 + 7 + 8;
  const paginas = []; let actual = []; let y = inicioP1;
  for (const it of d.items) {
    const { h } = renglonInfo(it);
    if (y + h > limite && actual.length) { paginas.push(actual); actual = []; y = inicioPn; }
    actual.push(it); y += h;
  }
  paginas.push(actual);
  if (y + 2 + altoResumen() > limite) paginas.push(null); // el resumen va solo en una hoja más

  const total = paginas.length;
  paginas.forEach((items, i) => {
    if (i > 0) doc.addPage('a4', 'portrait');
    let top = franjaOriginal(M) + 2;
    if (i === 0) { top = encabezado(top) + 4; top = datosEntrega(top) + 6; }
    else top = encabezadoContinuacion(top) + 6;
    if (items) {
      top = tituloTabla(top); top = cabeceraTabla(top);
      if (!items.length && i === 0) {
        letra(doc, 'normal', 10); doc.setTextColor(120);
        doc.text('Sin ítems', A4_W / 2, top + 5.6, { align: 'center' }); doc.setTextColor(0);
        top += 8.5;
      }
      for (const it of items) top = renglon(top, it);
    }
    if (i === total - 1) resumen(top + 2);
    pie(i + 1, total);
  });
  return doc;
}
