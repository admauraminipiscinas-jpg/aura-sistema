/* Función de servidor (Vercel) — Envía al cliente el correo de su compra.
   Adjunta TRES PDF: el remito (que se genera acá), el manual de usuario y
   la garantía (esos dos son iguales para todos, viajan junto con esta
   función y solo van en la venta nueva). El correo tiene diseño
   aspiracional: header de marca, hero con el estado, detalle de la orden,
   timeline de seguimiento y los canales de contacto.
   Claves: GMAIL_USER, GMAIL_APP_PASSWORD (viven solo en el servidor). */
import { createClient } from '@supabase/supabase-js';
import nodemailer from 'nodemailer';
import { jsPDF } from 'jspdf';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
/* El remito se dibuja con el mismo generador que usa la pantalla de ventas
   ("Ver remito"), así el que llega por mail y el que se descarga son iguales. */
import { construirRemito, datosRemito, nombreArchivoRemito } from '../remito-pdf.js';

/* Los PDF que van iguales para todos los clientes. Se suben al repo (raíz del
   sistema) y se sirven desde estas URL. Si cambia el dominio, actualizar acá.
   El nombre que ve el cliente en el correo es el de `nombre`. */
const SITIOS = ['https://www.sistemas-aura.com.ar', 'https://aura-sistema-sigma.vercel.app'];
const ADJUNTOS_FIJOS = [
  { archivo: 'manual-usuario-aura.pdf',   nombre: 'Manual_de_usuario_Aura.pdf' },
  { archivo: 'garantia-usuario-aura.pdf', nombre: 'Garantia_del_usuario_Aura.pdf' }
];

/* Trae un PDF fijo. Primero lo lee del propio paquete de la función (viaja
   junto con el código: ver `includeFiles` en vercel.json), así no depende de
   que el servidor pueda bajarlo por internet. Antes SOLO se bajaba por
   internet, y si esa descarga fallaba el adjunto se salteaba en silencio:
   el cliente recibía el remito sin manual ni garantía y nadie se enteraba.
   Si por algo no está en el paquete, se intenta bajarlo de los dos dominios. */
async function leerAdjuntoFijo(adj) {
  try {
    const buf = await readFile(path.join(process.cwd(), adj.archivo));
    if (buf && buf.length > 1000) return buf;
  } catch (e) { /* sigue con la descarga */ }
  for (const sitio of SITIOS) {
    try {
      const r = await fetch(`${sitio}/${adj.archivo}`);
      if (r.ok) {
        const buf = Buffer.from(await r.arrayBuffer());
        if (buf.length > 1000) return buf;
      }
    } catch (e) { /* prueba el siguiente */ }
  }
  return null;
}

/* Mail de contacto que LEE el cliente en el correo y en el pie del remito.
   Ojo: NO es la casilla desde la que sale el correo (esa es GMAIL_USER, y se
   cambia en Vercel sin tocar código). Si cambia este, hay que cambiarlo también
   en index.html (constante MAIL_CONTACTO) para que los dos remitos coincidan. */
const MAIL_CONTACTO = 'auraminipiscinas@gmail.com';

const montoAR = n => Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function generarPDF(v, cli) {
  const datos = datosRemito(v, {
    dni: cli.dni, telefono: cli.telefono, domicilio: cli.domicilio,
    localidad: cli.localidad, provincia: cli.provincia
  });
  return Buffer.from(construirRemito(jsPDF, datos).output('arraybuffer'));
}

/* ====== CORREO (copy del equipo de Aura) ====== */
function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

function emailHTML(v, tipo) {
  const nombre = esc((String(v.cliente || '').trim().split(' ')[0]) || 'cliente');
  const saldo = Number(v.saldo || 0);
  const P1 = 'style="font-size:16px;line-height:1.7;color:#33403b;margin:0 0 16px"';
  const P2 = 'style="font-size:16px;line-height:1.7;color:#33403b;margin:0"';
  const mensaje = tipo === 'cobro'
    ? (saldo <= 0
        ? `<p ${P1}>Registramos tu pago. <b>¡Tu cuenta quedó saldada, muchas gracias!</b></p><p ${P2}>Te adjuntamos el comprobante actualizado.</p>`
        : `<p ${P1}>Registramos tu pago. Te adjuntamos el comprobante actualizado.</p><p ${P2}>Saldo pendiente: <b>$ ${montoAR(saldo)}</b>.</p>`)
    : `<p ${P1}>Tu orden ya está siendo preparada con todo el cuidado que se merece. En el remito adjunto encontrás el detalle completo de tu compra, y junto a él te mandamos el <b>manual de usuario</b> y la <b>garantía</b> de tu minipiscina.</p><p ${P2}>Cuando esté lista, te avisamos. 😊</p>`;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>@media (max-width:480px){.aura-pad{padding-left:24px!important;padding-right:24px!important}}</style></head>
<body style="margin:0;padding:0;background:#eef2f1;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef2f1;padding:26px 12px">
<tr><td align="center">
  <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:18px;overflow:hidden">
    <tr><td class="aura-pad" style="padding:30px 40px 22px;text-align:center;border-bottom:1px solid #f0f3f2">
      <div style="font-size:30px;font-weight:700;letter-spacing:10px;color:#3f6f5e;font-family:Georgia,'Times New Roman',serif">AURA</div>
      <div style="font-size:10px;letter-spacing:6px;color:#9aa6a1;margin-top:4px">M I N I P I S C I N A S</div>
    </td></tr>
    <tr><td style="background:linear-gradient(135deg,#e9f5f2 0%,#dbefe9 100%);padding:30px 40px;text-align:center">
      <div style="font-size:23px;font-weight:800;color:#2b5347">¡Hola, ${nombre}!</div>
    </td></tr>
    <tr><td class="aura-pad" style="padding:28px 40px 6px">
      ${mensaje}
    </td></tr>
    <tr><td class="aura-pad" style="padding:24px 40px 6px">
      <p style="font-size:15px;line-height:1.6;color:#33403b;margin:0 0 14px">¿Alguna consulta? Escribinos, estamos acá para ayudarte:</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7faf9;border:1px solid #e8efec;border-radius:14px">
        <tr><td style="padding:16px 20px">
          <div style="font-size:14px;line-height:2.2;color:#33403b">
            <span style="display:inline-block;width:26px">📧</span><a href="mailto:${MAIL_CONTACTO}" style="color:#3f6f5e;text-decoration:none">${MAIL_CONTACTO}</a><br>
            <span style="display:inline-block;width:26px">📸</span><a href="https://instagram.com/Aura.minipiscinas" style="color:#3f6f5e;text-decoration:none">@Aura.minipiscinas</a><br>
            <span style="display:inline-block;width:26px">🌐</span><a href="https://www.minipiscinasaura.com" style="color:#3f6f5e;text-decoration:none">www.minipiscinasaura.com</a>
          </div>
        </td></tr>
      </table>
    </td></tr>
    <tr><td class="aura-pad" style="padding:26px 40px 8px;text-align:center">
      <p style="font-size:15.5px;line-height:1.6;color:#2b5347;font-weight:700;margin:0">Gracias por elegirnos. ¡Hasta pronto!</p>
      <p style="font-size:14px;color:#7c8a85;margin:6px 0 0">El equipo de Aura</p>
    </td></tr>
    <tr><td style="padding:20px 40px 28px;text-align:center;border-top:1px solid #f0f3f2">
      ${v.vendedor ? `<div style="font-size:11.5px;color:#9aa6a1;line-height:1.6">Te atendió: ${esc(v.vendedor)}</div>` : ''}
    </td></tr>
  </table>
</td></tr>
</table>
</body></html>`;
}


/* Fecha de emisión en hora de Argentina (el servidor corre en UTC) */
function hoyAR() {
  const p = new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric'
  }).formatToParts(new Date()).reduce((a, x) => (a[x.type] = x.value, a), {});
  return `${p.day}/${p.month}/${p.year}`;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' });
  try {
    const admin = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
    const token = (req.headers.authorization || '').replace('Bearer ', '');
    const { data: u, error: ue } = await admin.auth.getUser(token);
    if (ue || !u || !u.user) return res.status(401).json({ error: 'Sesión no válida' });

    // Solo usuarios con perfil activo pueden mandar correos con la marca Aura
    const { data: perfil } = await admin.from('perfiles').select('rol, activo').eq('id', u.user.id).single();
    if (!perfil || perfil.activo === false) return res.status(403).json({ error: 'Usuario sin acceso' });

    const { nro, soloRemito, tipo } = req.body || {};
    if (!nro) return res.status(400).json({ error: 'Falta el número de venta' });

    /* El remito se arma con los datos REALES de la base, no con lo que mande el
       navegador: así nadie puede usar este endpoint para mandar correos con la
       marca de Aura a direcciones arbitrarias ni con importes inventados. */
    const { data: vRow, error: vErr } = await admin.from('ventas').select('*').eq('id', nro).single();
    if (vErr || !vRow) return res.status(404).json({ error: 'La venta no existe' });

    const { data: itemsRow } = await admin.from('venta_items').select('*').eq('venta_id', nro);

    /* El nombre del vendedor sale del PERFIL, por su ID (`ventas.vendedor_id`),
       no del texto guardado en la venta: ese texto es la foto de cómo se
       llamaba el día de la venta. Así el remito siempre dice el nombre actual.
       Si la venta no tiene ID (cargada a mano con "Otro", o anterior a la
       migración de octubre 2026), se usa el texto guardado. */
    let nombreVendedorActual = '';
    if (vRow.vendedor_id) {
      const { data: pv } = await admin.from('perfiles').select('nombre, apellido').eq('id', vRow.vendedor_id).single();
      if (pv) nombreVendedorActual = `${pv.nombre || ''} ${pv.apellido || ''}`.trim();
    }
    const { data: cli } = vRow.cliente_id
      ? await admin.from('clientes').select('*').eq('id', vRow.cliente_id).single()
      : { data: null };

    if (!cli || !cli.email) return res.status(400).json({ error: 'El cliente no tiene email cargado' });

    const venta = {
      nro: vRow.id,
      cliente: vRow.cliente_nombre || `${cli.nombre || ''} ${cli.apellido || ''}`.trim(),
      dni: cli.dni || '',
      telefono: cli.telefono || '',
      localidad: `${cli.localidad || ''}${cli.provincia ? ` (${cli.provincia})` : ''}`,
      vendedor: nombreVendedorActual || vRow.vendedor || '',
      /* Fecha de emisión = fecha de la venta, así al reenviar el remito
         conserva la fecha original. Si la venta no la tuviera, se usa la de hoy. */
      fecha: vRow.fecha || hoyAR(),
      localidadVenta: vRow.localidad || '',
      provincia: vRow.provincia || '',
      estado: vRow.estado || '',
      total: Number(vRow.total || 0),
      iva: Number(vRow.iva || 0),
      factura: vRow.factura === true,
      saldo: Number(vRow.saldo || 0),
      email: cli.email,
      items: (itemsRow || []).map(i => ({ nombre: i.nombre, precio: Number(i.precio || 0), cant: i.cantidad }))
    };

    // Adjunto 1: remito generado
    const pdf = generarPDF({ ...venta, localidad: venta.localidadVenta }, cli);
    const attachments = [{ filename: nombreArchivoRemito(venta.nro, venta.cliente), content: pdf }];

    /* Adjuntos 2 y 3: manual de usuario y garantía — solo en la venta nueva,
       NO cuando es un cobro de saldo. Si alguno no se puede bajar, el correo
       sale igual con los que sí: el remito nunca se traba por esto. */
    const faltan = [];
    if (!soloRemito) {
      for (const adj of ADJUNTOS_FIJOS) {
        const buf = await leerAdjuntoFijo(adj);
        if (buf) attachments.push({ filename: adj.nombre, content: buf });
        else faltan.push(adj.nombre);
      }
    }
    if (faltan.length) console.error('enviar-remito: no se pudo adjuntar', faltan.join(', '), '— venta', venta.nro);

    /* Prueba sin enviar (solo para verificar en un preview que los adjuntos
       se cargan): devuelve qué archivos irían en el correo, sin mandarlo. */
    if (req.body && req.body.soloVerificar === true) {
      return res.status(200).json({ ok: true, verificacion: true,
        adjuntos: attachments.map(a => ({ nombre: a.filename, bytes: a.content.length })), faltan });
    }

    const transporter = nodemailer.createTransport({
      host: 'smtp.gmail.com', port: 465, secure: true,
      auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD }
    });

    await transporter.sendMail({
      from: `Aura Minipiscinas <${process.env.GMAIL_USER}>`,
      to: venta.email,
      subject: tipo === 'cobro' ? `Aura Minipiscinas · Comprobante de tu pago (Venta N°${venta.nro})` : `Aura Minipiscinas · Tu compra (Venta N°${venta.nro})`,
      html: emailHTML(venta, tipo),
      attachments
    });
    return res.status(200).json({ ok: true, email: cli.email, adjuntos: attachments.map(a => a.filename), faltan });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
}
