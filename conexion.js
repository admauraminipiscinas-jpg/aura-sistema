/* ============================================================
   AURA MINIPISCINAS — Conexión a Supabase (login + datos reales)
   Este archivo se carga DESPUÉS del sistema y reemplaza el login
   y el guardado para que todo quede en la base de datos.
   ============================================================ */

/* ====== SESIÓN ==============================================================
   La sesión queda guardada SOLO si la persona tildó "Mantener sesión iniciada"
   en la pantalla de entrada. Si la tildó, el token se guarda en esa computadora
   y sobrevive a cerrar el navegador; si no, queda solo en memoria y al recargar
   hay que volver a poner la contraseña.

   En los dos casos la sesión se cierra sola después de 2 horas sin usar el
   sistema. ESTO NO HAY QUE SACARLO: las computadoras del local las usa más de
   una persona, y sin el corte por inactividad el siguiente que abre el sistema
   entra con el usuario del anterior (un vendedor entrando como Maestro). El
   tilde opcional + el corte por inactividad son lo que permite la comodidad de
   no reingresar la contraseña sin volver a ese problema. */
const RECORDAR_KEY   = 'aura.recordar';
const ACTIVIDAD_KEY  = 'aura.ultimaActividad';
const INACTIVIDAD_MS = 2 * 60 * 60 * 1000;   // 2 horas

function recordarActivo(){ try{ return localStorage.getItem(RECORDAR_KEY)==='1'; }catch(_){ return false; } }

/* Dónde se guarda el token: en la computadora o solo en memoria. */
const _memoria = {};
const almacenSesion = {
  getItem(k){ return recordarActivo() ? localStorage.getItem(k) : (k in _memoria ? _memoria[k] : null); },
  setItem(k,v){ if(recordarActivo()){ try{ localStorage.setItem(k,v); }catch(_){} } else _memoria[k]=v; },
  removeItem(k){ try{ localStorage.removeItem(k); }catch(_){} delete _memoria[k]; }
};

/* Reloj de inactividad. */
function marcarActividad(){ try{ localStorage.setItem(ACTIVIDAD_KEY, String(Date.now())); }catch(_){} }
function sesionVencida(){
  try{ const t = +(localStorage.getItem(ACTIVIDAD_KEY)||0); return t>0 && (Date.now()-t) > INACTIVIDAD_MS; }
  catch(_){ return false; }
}

const SB = window.supabase.createClient(
  "https://dnamctecmutlmgblhnbg.supabase.co",
  "sb_publishable_GMWcvSFIPklV9e9PCb0c2g_GMKR_J-w",
  { auth: { persistSession: true, autoRefreshToken: true, storage: almacenSesion },
    /* `cache:'no-store'`: que el navegador del celular no pueda contestar con
       una copia guardada de una consulta anterior. Los datos que se muestran
       tienen que venir siempre de la base. */
    global: { fetch: (url, opciones) => fetch(url, {...(opciones||{}), cache:'no-store'}) } }
);
/* Marca de que este archivo cargó: index.html la usa para avisar si falló. */
window.SISTEMA_CONECTADO = true;

/* ---- Traer una tabla entera, de a tandas ----
   La base no devuelve más de 1.000 filas por consulta. Es un tope del
   servidor, no un error: llega una respuesta "correcta" pero incompleta y
   sin ningún aviso. Cuando `venta_items` pasó las 1.000 filas (noviembre
   de 2026, con ~280 ventas de 3 o 4 productos cada una) las ventas nuevas
   empezaron a verse SIN PRODUCTOS: el total y los pagos seguían bien
   porque salen de otras tablas, pero el detalle del pedido venía vacío.

   Esta función pide la tabla de a 1.000 filas y sigue pidiendo hasta que
   no venga nada más. Ordena siempre por una columna única (`id`) para que
   las tandas no se pisen ni se saltee ninguna fila en el medio. */
async function traerTodasLasFilas(tabla, columna, descendente){
  const TANDA = 1000;      /* lo máximo que contesta el servidor de una vez */
  const TOPE  = 200000;    /* freno de seguridad, para no quedar dando vueltas */
  let desde = 0; const filas = [];
  for(;;){
    const r = await SB.from(tabla).select('*')
                     .order(columna || 'id', {ascending: !descendente})
                     .range(desde, desde + TANDA - 1);
    if(r.error) return {data:null, error:r.error};
    const lote = r.data || [];
    for(const f of lote) filas.push(f);
    if(lote.length === 0 || filas.length >= TOPE) break;
    desde += lote.length;
  }
  return {data:filas, error:null};
}

/* ---- Cargar todos los datos desde la base al iniciar sesión ---- */
async function cargarTodo(){
  const [p,c,e,cat,v,vi,per] = await Promise.all([
    SB.from('productos').select('*').order('nombre'),
    traerTodasLasFilas('clientes','id'),
    SB.from('estados').select('*').order('orden'),
    SB.from('categorias').select('*').order('orden'),
    traerTodasLasFilas('ventas','id',true),
    traerTodasLasFilas('venta_items','id'),
    SB.from('perfiles').select('*').order('rol'),
  ]);
  const err = [p,c,e,cat,v,vi,per].find(r=>r.error);
  if(err) throw new Error(err.error.message);

  /* Tablas nuevas (resilientes: si todavía no corriste la migración SQL,
     no rompen el login; simplemente quedan vacías / con permisos por defecto). */
  let pagosData=[], audData=[], permData=[], ajustesData=[];
  try{ const r=await traerTodasLasFilas('pagos','id'); if(!r.error) pagosData=r.data||[]; }catch(_){}
  try{ const r=await SB.from('auditoria').select('*').order('creado',{ascending:false}).limit(1000); if(!r.error) audData=r.data||[]; }catch(_){}
  try{ const r=await SB.from('permisos').select('*'); if(!r.error) permData=r.data||[]; }catch(_){}
  try{ const r=await SB.from('ajustes').select('*'); if(!r.error) ajustesData=r.data||[]; }catch(_){}

  PRODUCTOS.length=0; (p.data||[]).forEach(r=>PRODUCTOS.push({id:r.id,nombre:r.nombre,desc:r.descripcion||'',cat:r.categoria,precio:Number(r.precio),costo:Number(r.costo||0),stock:r.stock,descStock:r.descuenta_stock===true,activo:r.activo!==false}));
  CLIENTES.length=0; (c.data||[]).forEach(r=>CLIENTES.push({id:r.id,nombre:r.nombre,apellido:r.apellido,dni:r.dni,tel:r.telefono,mail:r.email,provincia:r.provincia,localidad:r.localidad,domicilio:r.domicilio||'',saldo:Number(r.saldo||0),activo:r.activo!==false}));
  ESTADOS.length=0; (e.data||[]).forEach(r=>ESTADOS.push({nombre:r.nombre,color:r.color||'gris'}));
  CATEGORIAS.length=0; (cat.data||[]).forEach(r=>CATEGORIAS.push(r.nombre));
  const pagosByV={}; pagosData.forEach(r=>{(pagosByV[r.venta_id]=pagosByV[r.venta_id]||[]).push({id:r.id,monto:Number(r.monto||0),metodo:r.metodo||'',fecha:r.fecha,usuario:r.usuario||'',chofer:r.chofer||null,rendido:r.rendido===true,rendido_fecha:r.rendido_fecha||null,rendido_por:r.rendido_por||'',usd:(r.usd==null?null:Number(r.usd)),cotiz:(r.cotizacion==null?null:Number(r.cotizacion))});});
  const byV={}; (vi.data||[]).forEach(r=>{(byV[r.venta_id]=byV[r.venta_id]||[]).push({nombre:r.nombre,precio:Number(r.precio),cant:r.cantidad,categoria:r.categoria});});
  /* ¿La base ya tiene la columna `vendedor_id`? (migracion_2026-10_vendedor_por_id.sql)
     Con select('*') toda fila la trae, aunque esté vacía. Si la migración no se
     corrió, no existe la propiedad y el sistema sigue funcionando por nombre. */
  HAY_VENDEDOR_ID = (v.data||[]).some(r=>Object.prototype.hasOwnProperty.call(r,'vendedor_id'));
  VENTAS.length=0; (v.data||[]).forEach(r=>VENTAS.push({nro:r.id,cliente:r.cliente_nombre||'',localidad:r.localidad||'',provincia:r.provincia||'',total:Number(r.total),iva:Number(r.iva||0),factura:r.factura===true,saldo:Number(r.saldo||0),estado:r.estado,vendedor:r.vendedor||'',vendedorId:r.vendedor_id||null,fecha:r.fecha,entrega:r.entrega||'',clienteId:r.cliente_id,cancelada:r.cancelada===true,nota:r.nota||'',notaCobros:r.nota_cobros||'',chofer:r.chofer||null,origen:r.origen||null,items:byV[r.id]||[],pagos:pagosByV[r.id]||[]}));
  HISTORIAL.length=0; historialDesdeVentas(VENTAS).forEach(l=>HISTORIAL.push(l));
  USUARIOS.length=0; (per.data||[]).forEach(r=>USUARIOS.push({id:r.id,nombre:r.nombre||'',ap:r.apellido||'',user:r.usuario||'',rol:r.rol,activo:r.activo!==false,pass:'••••'}));
  AUDITORIA.length=0; audData.forEach(r=>AUDITORIA.push({usuario:r.usuario||'',rol:r.rol||'',accion:r.accion||'',entidad:r.entidad||'',entidad_id:r.entidad_id||'',detalle:r.detalle||'',creado:r.creado}));
  /* Permisos: arrancar de los valores por defecto y sobreescribir con lo guardado en la base. */
  PERMISOS = JSON.parse(JSON.stringify(PERMISOS_DEFAULT));
  permData.forEach(r=>{ if(!PERMISOS[r.rol]) PERMISOS[r.rol]={}; PERMISOS[r.rol][r.permiso]=r.permitido?1:0; });
  /* Bonificación vigente (cartel de Vender). Si la tabla `ajustes` todavía no
     existe, quedan los valores de fábrica que trae index.html. */
  const promoGuardada = ajustesData.find(r=>r.clave==='promo_bonificacion');
  if(promoGuardada && promoGuardada.valor){
    const v=promoGuardada.valor;
    PROMO = {activa:v.activa!==false, hasta:v.hasta||'', texto:v.texto||'',
             productos:Array.isArray(v.productos)?v.productos.map(Number):[]};
  }
  /* Marca de cuándo se trajeron: es lo que muestra el botón 🔄 de la barra. */
  marcarDatosCargados();
}

/* ---- Auditoría: registra en memoria y persiste en la base ---- */
window.auditar = function(accion, entidad, entidadId, detalle){
  const reg={usuario:nombreUsuario(), rol:USUARIO_ACTUAL.rol, accion, entidad:entidad||'', entidad_id:entidadId!=null?String(entidadId):'', detalle:detalle||'', creado:new Date().toISOString()};
  AUDITORIA.unshift(reg);
  try{ SB.from('auditoria').insert({usuario:reg.usuario,rol:reg.rol,accion:reg.accion,entidad:reg.entidad,entidad_id:reg.entidad_id,detalle:reg.detalle}).then(()=>{}); }catch(_){}
};

/* ---- Persistencias auxiliares ---- */
/* El stock se guarda por una función de la base que toca SOLO esa columna:
   así el vendedor puede descontar stock al vender sin poder tocar precios.
   Si todavía no corriste `migracion_2026-08_seguridad.sql`, la función no
   existe y caemos al update directo de siempre. */
window.persistirStock = function(p){
  try{
    SB.rpc('aura_set_stock',{p_id:p.id, p_stock:String(p.stock)}).then(({error})=>{
      if(error) SB.from('productos').update({stock:String(p.stock)}).eq('id',p.id).then(()=>{});
    });
  }catch(_){}
};
window.persistirPermisos = async function(perm){
  try{
    const rows=[]; ROLES_CONFIG.forEach(r=>{ PERMISOS_LISTA.forEach(pp=>{ rows.push({rol:r,permiso:pp.k,permitido:!!(perm[r]&&perm[r][pp.k])}); }); });
    const res=await SB.from('permisos').upsert(rows,{onConflict:'rol,permiso'});
    if(res.error) toast("⚠️ Error guardando permisos: "+res.error.message);
  }catch(ex){ toast("⚠️ Error guardando permisos: "+ex.message); }
};

/* ---- Login real con Supabase Auth ---- */
window.ingresar = async function(){
  const raw=$("#logUser").value.trim();
  const email=raw.includes('@') ? raw.toLowerCase() : raw.toLowerCase().replace(/\s+/g,'-')+'@aura.local';
  const pass=$("#logPass").value;
  $("#logErr").style.color=""; $("#logErr").textContent="Ingresando…";
  /* La preferencia se guarda ANTES de entrar: el token se escribe durante el
     login y tiene que saber si va a la computadora o solo a la memoria. */
  try{ localStorage.setItem(RECORDAR_KEY, ($("#logRecordar")&&$("#logRecordar").checked) ? '1' : '0'); }catch(_){}
  const {data,error}=await SB.auth.signInWithPassword({email,password:pass});
  if(error){ $("#logErr").textContent="Usuario o contraseña incorrectos."; return; }
  const {data:perfil,error:pe}=await SB.from('perfiles').select('*').eq('id',data.user.id).single();
  if(pe||!perfil){ $("#logErr").textContent="Tu usuario no tiene perfil/rol asignado."; await SB.auth.signOut(); return; }
  if(perfil.activo===false){ $("#logErr").textContent="Usuario inactivo. Consultá con el Maestro."; await SB.auth.signOut(); return; }
  try{ await abrirApp(perfil); }catch(ex){ $("#logErr").textContent="Error cargando datos: "+ex.message; }
};

/* ---- Entrada a la app con un perfil ya validado (login o sesión guardada) ---- */
async function abrirApp(perfil){
  /* El `id` es el ID interno del perfil: nunca cambia, aunque le cambien el
     nombre. Es con lo que el sistema decide qué ventas son suyas. */
  USUARIO_ACTUAL={id:perfil.id, nombre:perfil.nombre||'Usuario', ap:perfil.apellido||'', rol:perfil.rol};
  await cargarTodo();
  marcarActividad();
  $("#logErr").textContent="";
  $("#loginScreen").style.display="none"; $("#appWrap").style.display="";
  actualizarTopbarUsuario();
  nav(tabsPermitidas()[0]);
}

/* Volver a la pantalla de entrada. `motivo` se muestra en el cartel del login. */
function volverAlLogin(motivo){
  $("#appWrap").style.display="none"; $("#loginScreen").style.display="flex";
  $("#logPass").value="";
  const e=$("#logErr"); if(e){ e.style.color=""; e.textContent=motivo||""; }
  const u=$("#logUser"); if(u) u.focus();
}

/* Cuando el cierre lo pedimos nosotros (botón Salir o las 2 horas), ya
   mostramos el cartel que corresponde: el aviso automático no tiene que
   pisarlo. */
let _cierreNuestro = false;
function marcarCierreNuestro(){ _cierreNuestro = true; setTimeout(()=>{ _cierreNuestro = false; }, 4000); }

/* Si la sesión se cae sola (el permiso se venció mientras la pestaña estaba
   guardada, o el Maestro desactivó al usuario), avisamos en vez de dejar la
   pantalla con datos viejos que ya no se pueden guardar. */
SB.auth.onAuthStateChange(function(evento){
  if(evento !== 'SIGNED_OUT' || _cierreNuestro) return;
  if(!adentroDelSistema()) return;
  volverAlLogin("Se cerró tu sesión. Ingresá de nuevo para seguir trabajando con los datos al día.");
});

window.salir = async function(){
  marcarCierreNuestro();
  /* Con mala señal, el cierre de sesión puede quedar colgado. No lo esperamos
     más de 2 segundos y medio: la pantalla de entrada tiene que aparecer. */
  try{ await Promise.race([SB.auth.signOut(), new Promise(r=>setTimeout(r,2500))]); }catch(e){}
  /* Borramos la marca de actividad pero dejamos la preferencia del tilde, así
     no hay que volver a tildarlo en la computadora propia cada vez. */
  try{ localStorage.removeItem(ACTIVIDAD_KEY); }catch(_){}
  volverAlLogin("");
};

/* Cierre automático cuando pasaron 2 horas sin tocar el sistema. */
async function cerrarPorInactividad(){
  marcarCierreNuestro();
  try{ await SB.auth.signOut(); }catch(_){}
  try{ localStorage.removeItem(ACTIVIDAD_KEY); }catch(_){}
  volverAlLogin("Cerramos la sesión por seguridad: pasaron 2 horas sin usar el sistema.");
}

/* ---- Guardado: NUEVA VENTA (+ ítems, IVA, pago inicial, stock) ---- */
/* Igual que el alta de cliente: sin esto, un doble clic en "Confirmar venta"
   cargaba la venta dos veces (y descontaba el stock dos veces). */
window.confirmarVenta = function(){ return unSoloGuardado('venta', '#btnConfirmarVenta', _confirmarVentaReal); };
async function _confirmarVentaReal(){
  if(!clienteActual){ toast("⚠️ Cargá el cliente primero"); return; }
  if(!carrito.length){ toast("⚠️ Agregá al menos un producto"); return; }
  /* Fecha y vendedor: para el vendedor común son siempre hoy y él mismo.
     El Maestro puede fecharla en el pasado y atribuirla a otro (carga histórica). */
  const carga=datosCargaHistorica();
  const errEnt=validarEntrega(carga);
  if(errEnt){ toast(errEnt); $("#vEntrega")?.focus(); return; }
  if(esMaestro() && $("#vVendedor")?.value==="__otro__" && !($("#vVendedorOtro")?.value||"").trim()){
    toast("⚠️ Escribí el nombre del vendedor"); $("#vVendedorOtro")?.focus(); return;
  }
  const c=clienteActual;
  const total=carrito.reduce((a,i)=>a+i.precio*i.cant,0);
  const iva=ventaFactura?total*IVA_PCT:0;
  const gran=total+iva;
  const cobrado=Math.max(0, Math.min(gran, +($("#vCobro").value||0)));
  const metodo=($("#vPago")?.value||"Efectivo");
  const entrega=($("#vEntrega")?.value||"")||null;
  const nota=($("#vNota")?.value||"").trim();
  const remito=$("#vRemito").checked;
  /* El vendedor va por ID (`vendedor_id`): es lo que manda. El nombre se
     sigue guardando, pero solo como foto de cómo se llamaba ese día.
     Si la migración de octubre 2026 todavía no se corrió, la columna no
     existe y se manda solo el nombre, como antes. */
  const filaVenta={
    cliente_id:c.id, cliente_nombre:`${c.nombre} ${c.apellido}`, vendedor:carga.vendedor,
    fecha:carga.fecha, entrega, total, iva, factura:ventaFactura, saldo:gran-cobrado,
    estado:"Procesando pedido", provincia:c.provincia, localidad:`${c.localidad} (${c.provincia})`, nota
  };
  if(HAY_VENDEDOR_ID && carga.vendedorId) filaVenta.vendedor_id=carga.vendedorId;
  let {data,error}=await SB.from('ventas').insert(filaVenta).select().single();
  /* Red de seguridad: si la base rechaza la columna (migración a medio correr),
     se reintenta sin ella en vez de perder la venta. */
  if(error && /vendedor_id/.test(error.message||'')){
    delete filaVenta.vendedor_id; HAY_VENDEDOR_ID=false;
    ({data,error}=await SB.from('ventas').insert(filaVenta).select().single());
  }
  if(error){ toast("⚠️ Error al guardar la venta: "+error.message); return; }
  const nro=data.id;
  const items=carrito.map(i=>({venta_id:nro,nombre:i.nombre,precio:i.precio,cantidad:i.cant,categoria:(PRODUCTOS.find(p=>p.id===i.id)||{}).cat||null}));
  if(items.length){ const r=await SB.from('venta_items').insert(items); if(r.error){ toast("⚠️ Venta guardada, pero error en ítems: "+r.error.message); } }
  // Pago inicial registrado
  let pagos=[];
  if(cobrado>0){ pagos=[{monto:cobrado,metodo,fecha:data.fecha,usuario:carga.vendedor}];
    try{ await SB.from('pagos').insert({venta_id:nro,monto:cobrado,metodo,fecha:data.fecha,usuario:carga.vendedor}); }catch(_){} }
  /* Descuento de stock automático. En una carga histórica NO se descuenta: esa
     mercadería salió hace meses y el stock de hoy ya lo refleja; descontarla de
     nuevo dejaría el número por debajo de lo real. */
  if(!carga.historica) descontarStockVenta(carrito);
  // Envío automático del remito por mail (no bloquea la pantalla).
  // El servidor arma el remito con los datos de la base a partir del número de venta.
  /* Avisamos en pantalla si el correo salió o no. Antes el cartel decía
     "remito a tal mail" apenas se guardaba la venta, sin esperar la respuesta:
     si el envío fallaba (por ejemplo, porque venció la contraseña de Gmail)
     nadie se enteraba y el cliente se quedaba sin su comprobante. */
  if(remito && c.mail){
    enviarRemito({nro})
      .then(j=>toast((j&&j.faltan&&j.faltan.length)
        ? `⚠️ Remito enviado a ${c.mail}, pero SIN ${j.faltan.join(' ni ')}. Reenvialo con "Correo completo".`
        : `📧 Remito enviado a ${c.mail}`))
      .catch(e=>{
        console.warn('Remito mail:',e);
        toast(`⚠️ La venta #${nro} se guardó, pero NO se pudo enviar el remito a ${c.mail}. Reenvialo con el botón 📤.`);
      });
  }
  VENTAS.unshift({nro,cliente:`${c.nombre} ${c.apellido}`,localidad:`${c.localidad} (${c.provincia})`,provincia:c.provincia,total,iva,factura:ventaFactura,saldo:gran-cobrado,estado:"Procesando pedido",vendedor:carga.vendedor,vendedorId:(data.vendedor_id||carga.vendedorId||null),fecha:data.fecha,entrega:entrega||"",clienteId:c.id,cancelada:false,nota,pagos,items:carrito.map(i=>({nombre:i.nombre,precio:i.precio,cant:i.cant,categoria:(PRODUCTOS.find(p=>p.id===i.id)||{}).cat}))});
  /* La auditoría registra quién la cargó (nombreUsuario) y, si es histórica,
     a quién se le atribuyó y con qué fecha. */
  /* Qué se regaló en esta venta y si estaba autorizado: es lo que después
     permite ver quién bonifica de más. */
  const bonificados = carrito.filter(i=>{ const p=PRODUCTOS.find(x=>x.id===i.id); return esBonificacion(p||i); });
  const detalleBonif = bonificados.length
    ? ` · bonificó: ${bonificados.map(i=>{ const p=PRODUCTOS.find(x=>x.id===i.id)||i; return `${i.cant}× ${i.nombre}${bonificacionPermitida(p)?'':' (SIN AUTORIZAR)'}`; }).join(', ')}`
    : '';
  auditar(carga.historica?"Venta cargada (histórica)":"Venta creada","venta",nro,
    `Cliente ${c.nombre} ${c.apellido} · Total ${money(gran)}${ventaFactura?' (c/IVA)':''}`+
    (carga.historica?` · fecha ${fmtFechaCorta(carga.fecha)} · vendedor ${carga.vendedor}`:'')+detalleBonif);
  toast(`✅ Venta #${nro} guardada`+(carga.historica?` · ${fmtFechaCorta(carga.fecha)} · ${carga.vendedor}`:'')+(remito&&c.mail?` · enviando remito…`:""));
  respaldarEnSheet(nro);
  nav("ventas");
}

/* ---- Guardado: EDICIÓN DE VENTA (persiste lo que cambió la pantalla) ----
   OJO con los permisos: cuando la base rechaza una edición por RLS no devuelve
   error, simplemente no toca ninguna fila. Por eso pedimos siempre las filas
   afectadas (.select) y, si vuelven vacías, cortamos ANTES de insertar los
   ítems nuevos y dejamos la venta como estaba. Sin esto, cada intento fallido
   sumaba una copia de los productos y la venta terminaba con todo duplicado. */
const _guardarEdicionVenta = window.guardarEdicionVenta;
window.guardarEdicionVenta = function(nro){
  const nuevos = (editDraft && editDraft.nuevosPagos) ? editDraft.nuevosPagos.slice() : [];
  const vAntes = VENTAS.find(x=>x.nro===nro);
  const copiaPrevia = vAntes ? JSON.parse(JSON.stringify(vAntes)) : null;
  /* Foto del cliente y de la copia de su nombre en cada venta, para poder
     volver atrás si la base rechaza el cambio. */
  const cli = vAntes ? CLIENTES.find(x=>x.id===vAntes.clienteId) : null;
  const cliPrevio = cli ? {...cli} : null;
  const copiasPrevias = cli ? VENTAS.filter(x=>x.clienteId===cli.id).map(x=>({v:x, cliente:x.cliente, provincia:x.provincia, localidad:x.localidad})) : [];
  const ok = _guardarEdicionVenta(nro);   // actualiza memoria + audita + cierra modal
  if(!ok) return false;
  const v = VENTAS.find(x=>x.nro===nro); if(!v) return true;
  const cambioCliente = cli && EDIT_CAMPOS_CLIENTE.some(([k])=>(cli[k]||'')!==(cliPrevio[k]||''));
  (async()=>{
    /* 1) Datos del cliente. Va aparte de la venta: si uno de los dos falla,
          el otro se guarda igual y el cartel dice cuál no entró. */
    if(cambioCliente){
      let fichaOk = false;
      try{ await persistirCliente(cli); fichaOk = true; }
      catch(ex){
        Object.assign(cli, cliPrevio);
        copiasPrevias.forEach(p=>Object.assign(p.v, {cliente:p.cliente, provincia:p.provincia, localidad:p.localidad}));
        renderTablaVentas(); renderCliTabla();
        toast("⚠️ No se pudieron guardar los datos del cliente: "+(ex.message||ex));
      }
      if(fichaOk){
        try{ await copiarClienteEnVentas(cli); respaldarVentasDelCliente(cli.id, nro); }
        catch(ex){ toast("⚠️ El cliente se guardó, pero no se actualizó en sus ventas: "+(ex.message||ex)); }
      }
    }
    /* 2) La venta. */
    try{
      const r1=await SB.from('ventas').update({total:v.total, iva:v.iva, factura:v.factura, saldo:v.saldo, nota:v.nota, entrega:v.entrega||null}).eq('id',nro).select('id');
      if(r1.error) throw r1.error;
      if(!r1.data || !r1.data.length) throw new Error("no tenés permiso para editar esta venta");
      /* Primero insertamos los ítems nuevos y recién después borramos los viejos:
         si el insert falla, la venta no se queda sin productos. */
      const {data:itemsViejos}=await SB.from('venta_items').select('id').eq('venta_id',nro);
      if(v.items.length){ const r2=await SB.from('venta_items').insert(v.items.map(i=>({venta_id:nro,nombre:i.nombre,precio:i.precio,cantidad:i.cant,categoria:i.categoria||null}))); if(r2.error) throw r2.error; }
      if(itemsViejos && itemsViejos.length){
        const rd=await SB.from('venta_items').delete().in('id',itemsViejos.map(x=>x.id)).select('id');
        if(rd.error) throw rd.error;
        if(!rd.data || rd.data.length!==itemsViejos.length){
          toast("⚠️ La venta #"+nro+" quedó con productos repetidos. Avisá al administrador.");
        }
      }
      if(nuevos.length){ const r3=await SB.from('pagos').insert(nuevos.map(pp=>({venta_id:nro,monto:pp.monto,metodo:pp.metodo,fecha:pp.fecha,usuario:pp.usuario}))); if(r3.error) throw r3.error; }
      respaldarEnSheet(nro);
    }catch(ex){
      /* No se guardó: dejamos la venta como estaba para que la pantalla no mienta.
         El nombre y la localidad del cliente quedan como los dejó el paso 1. */
      if(copiaPrevia){
        const {cliente, provincia, localidad} = v;
        Object.assign(v, copiaPrevia, {cliente, provincia, localidad});
        renderTablaVentas(); renderCliTabla();
      }
      toast("⚠️ No se pudo guardar la venta #"+nro+": "+(ex.message||ex));
    }
  })();
  return true;
};

/* Guarda la ficha del cliente. */
async function persistirCliente(c){
  const r=await SB.from('clientes').update({nombre:c.nombre, apellido:c.apellido||'', dni:c.dni||'', telefono:c.tel||'', email:c.mail||'',
    provincia:c.provincia||'', localidad:c.localidad||'', domicilio:c.domicilio||''}).eq('id',c.id).select('id');
  if(r.error) throw r.error;
  if(!r.data || !r.data.length) throw new Error("no tenés permiso para editar este cliente");
}
/* Actualiza la copia del nombre y la localidad del cliente en todas sus ventas
   (ventas.cliente_nombre es lo que muestra la lista). Un vendedor solo puede
   tocar sus propias ventas: las ajenas las saltea la base sin dar error. */
async function copiarClienteEnVentas(c){
  const r=await SB.from('ventas').update({cliente_nombre:nombreClienteVenta(c), provincia:c.provincia||'', localidad:localidadClienteVenta(c)}).eq('cliente_id',c.id);
  if(r.error) throw r.error;
}
/* Copia en la planilla de las ventas del cliente (menos la que se está
   editando, que se respalda sola cuando termina de guardarse). */
function respaldarVentasDelCliente(id, excepto){
  VENTAS.filter(x=>x.clienteId===id && x.nro!==excepto).forEach(x=>respaldarEnSheet(x.nro));
}

/* ---- Copia de seguridad en la planilla de Google ----
   Se dispara sola cada vez que una venta se crea, se edita, se cobra o se
   cancela. Mandamos solo el número: el servidor arma la fila leyendo la base.
   No molesta al vendedor si falla (queda anotado en la consola) porque la
   venta ya quedó guardada igual; la planilla es una copia, no el original. */
async function respaldarEnSheet(nro){
  try{
    const {data:{session}} = await SB.auth.getSession();
    const r = await fetch('/api/backup-sheet',{
      method:'POST',
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+(session?session.access_token:'')},
      body: JSON.stringify({nro})
    });
    const j = await r.json();
    if(j.sinConfigurar){
      /* Faltan las variables en Vercel. Avisamos una vez por sesión: si alguien
         ya creó la planilla y configuró todo, tiene que enterarse de que no está
         llegando; si nunca la usó, el cartel aparece una sola vez y listo. */
      if(!window.__avisoSheet){
        window.__avisoSheet = true;
        toast("⚠️ La planilla de respaldo no está conectada: faltan SHEET_WEBHOOK_URL y SHEET_TOKEN en Vercel.");
      }
      return;
    }
    if(!j.ok){
      console.warn('Copia en la planilla:', j.error||'no se pudo guardar', j.respuesta||'');
      /* Avisamos en pantalla una sola vez por sesión: si la copia de seguridad
         no está funcionando hay que enterarse, pero sin repetir el cartel en
         cada venta. */
      if(!window.__avisoSheet){
        window.__avisoSheet = true;
        toast("⚠️ La venta se guardó, pero NO se copió a la planilla de Google. Probá la conexión desde Ventas → ⚙️.");
      }
    }
  }catch(ex){ console.warn('Copia en la planilla:', ex.message||ex); }
}

/* Prueba de la conexión con la planilla: manda la última venta y muestra en
   pantalla el resultado exacto, para no tener que mirar los registros de Vercel. */
window.probarSheet = async function(){
  const v = VENTAS[0];
  if(!v){ toast("No hay ventas para probar"); return; }
  toast("Probando la conexión con la planilla…");
  try{
    const {data:{session}} = await SB.auth.getSession();
    const r = await fetch('/api/backup-sheet',{
      method:'POST',
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+(session?session.access_token:'')},
      body: JSON.stringify({nro:v.nro})
    });
    let j={}; try{ j = await r.json(); }catch(_){ }
    if(j.sinConfigurar){ toast("⚠️ Faltan cargar SHEET_WEBHOOK_URL y SHEET_TOKEN en Vercel (y hacer Redeploy)."); return; }
    if(j.ok){ window.__avisoSheet=false; toast(`✅ Funciona: la venta #${v.nro} quedó escrita en la planilla`); return; }
    toast("⚠️ "+(j.error||"No se pudo escribir en la planilla"));
    console.warn('Prueba de planilla:', j);
  }catch(ex){ toast("⚠️ Error de conexión: "+(ex.message||ex)); }
};

/* ---- Envío de correos al cliente ----
   Solo mandamos el número de venta: el servidor resuelve el destinatario y los
   importes contra la base. `soloRemito` manda únicamente el comprobante;
   sin esa marca se adjuntan también el manual de usuario y la garantía. */
async function enviarRemito({nro, soloRemito, tipo}){
  const {data:{session}}=await SB.auth.getSession();
  const r=await fetch('/api/enviar-remito',{
    method:'POST',
    headers:{'Content-Type':'application/json','Authorization':'Bearer '+(session?session.access_token:'')},
    body:JSON.stringify({nro, soloRemito:!!soloRemito, tipo})
  });
  let j={}; try{ j=await r.json(); }catch(_){}
  if(!r.ok||!j.ok) throw new Error(j.error||'No se pudo enviar el correo');
  return j;
}

async function _enviarRemitoVenta(nro, completo){
  const v=VENTAS.find(x=>x.nro===nro); if(!v){ toast("Venta no encontrada"); return; }
  const c=CLIENTES.find(x=>x.id===v.clienteId)||{};
  if(!c.mail){ toast("⚠️ El cliente no tiene email cargado"); return; }
  toast("Enviando…");
  try{
    const j=await enviarRemito({nro, soloRemito:!completo});
    auditar(completo?"Correo completo reenviado":"Comprobante reenviado","venta",nro,j.email||c.mail);
    if(j.faltan&&j.faltan.length) toast("⚠️ Enviado a "+(j.email||c.mail)+", pero SIN "+j.faltan.join(" ni ")+".");
    else toast("✅ Enviado a "+(j.email||c.mail));
  }catch(ex){ toast("⚠️ "+(ex.message||'Error de conexión al enviar el correo')); }
}
window.reenviarComprobante = function(nro){ cerrarModal(); _enviarRemitoVenta(nro,false); };
window.reenviarCorreoCompleto = function(nro){ cerrarModal(); _enviarRemitoVenta(nro,true); };

/* ---- Guardado: CLIENTE (alta/edición) ---- */
/* Un guardado tarda lo que tarda la base en contestar (varias décimas de
   segundo). En ese rato el botón seguía activo: si se apretaba otra vez —o el
   mouse mandaba un doble clic— salían dos altas iguales y el cliente quedaba
   cargado dos veces. Esto deja pasar solo la primera y bloquea el botón hasta
   que termina. */
const _guardadoEnCurso = {};
async function unSoloGuardado(clave, selectorBoton, tarea){
  if(_guardadoEnCurso[clave]) return;          // ya hay uno en camino: ignoramos el clic
  _guardadoEnCurso[clave] = true;
  const btn = selectorBoton ? document.querySelector(selectorBoton) : null;
  const textoOriginal = btn ? btn.textContent : null;
  if(btn){ btn.disabled = true; btn.style.opacity = "0.65"; btn.style.cursor = "wait"; btn.textContent = "Guardando…"; }
  try{ return await tarea(); }
  finally{
    _guardadoEnCurso[clave] = false;
    if(btn && document.body.contains(btn)){ btn.disabled=false; btn.style.opacity=""; btn.style.cursor=""; btn.textContent=textoOriginal; }
  }
}

window.guardarCliente = function(){ return unSoloGuardado('cliente', '#btnGuardarCliente', _guardarClienteReal); };
async function _guardarClienteReal(){
  const campos={nombre:$("#cNombre"),apellido:$("#cApellido"),dni:$("#cDni"),tel:$("#cTel"),provincia:$("#cProvincia"),localidad:$("#cLocalidad"),mail:$("#cMail")};
  let faltan=false; Object.values(campos).forEach(el=>{const v=!el.value.trim(); el.classList.toggle("err",v); if(v)faltan=true;});
  if(faltan){ toast("⚠️ Completá todos los campos obligatorios (*)"); return; }
  const mail=campos.mail.value.trim();
  if(!/^\S+@\S+\.\S+$/.test(mail)){ campos.mail.classList.add("err"); toast("⚠️ Revisá el email del cliente"); return; }
  const datos={nombre:campos.nombre.value.trim(),apellido:campos.apellido.value.trim(),dni:campos.dni.value.trim(),tel:campos.tel.value.trim(),provincia:campos.provincia.value,localidad:campos.localidad.value.trim(),mail,
    domicilio:(($("#cDomicilio")||{}).value||"").trim()};   // opcional: queda vacío si no lo cargan
  const fila={nombre:datos.nombre,apellido:datos.apellido,dni:datos.dni,telefono:datos.tel,email:datos.mail,provincia:datos.provincia,localidad:datos.localidad,domicilio:datos.domicilio};
  const editId = (modalModo==="venta" && clienteActual) ? clienteActual.id
               : (typeof clienteEditId!=="undefined" && clienteEditId!=null) ? clienteEditId : null;

  /* El DNI no se puede repetir: es lo que identifica a una persona. Si ya hay
     otra ficha con ese documento, avisamos quién es en vez de dejar que se
     cargue un cliente duplicado (o que se le ponga a uno el DNI de otro).
     Comparamos solo los números, así "20.123.456" y "20123456" son el mismo. */
  const soloNumeros = t => String(t||'').replace(/\D/g,'');
  const dniNuevo = soloNumeros(datos.dni);
  if(dniNuevo){
    /* El vendedor no tiene todos los clientes en memoria: le preguntamos a la base. */
    if(restringeVentas() && !CLIENTES.some(x => x.id!==editId && soloNumeros(x.dni)===dniNuevo)) await buscarClientePorDni(dniNuevo);
    const repetido = CLIENTES.find(x => x.id!==editId && soloNumeros(x.dni)===dniNuevo);
    if(repetido){
      campos.dni.classList.add("err"); campos.dni.focus();
      /* Mostramos el cartel con el botón "Usar este cliente" para que no quede
         trabado: el DNI no se puede repetir, pero la ficha que ya existe se
         puede reutilizar para esta venta. */
      if(typeof chequearDniExistente==="function") chequearDniExistente();
      toast(`⚠️ El DNI ${datos.dni} ya es de ${repetido.nombre} ${repetido.apellido||''}. Usá el botón "Usar este cliente".`.replace(/\s+/g,' '));
      return;
    }
  }
  /* Fechas de entrega cambiadas en la ficha (solo al editar desde Clientes).
     Se validan antes de escribir nada. */
  const ent = (editId!=null && modalModo==="clientes") ? entregasEditadasCliente() : {cambios:[]};
  if(ent.error){ toast(ent.error); return; }
  const entregasMal = [];
  if(editId!=null){
    const r=await SB.from('clientes').update(fila).eq('id',editId).select('id'); if(r.error){ toast("⚠️ Error: "+r.error.message); return; }
    /* Si la base no tocó ninguna fila es por permisos (un vendedor con un
       cliente que cargó otro): avisamos en vez de decir "guardado". */
    if(!r.data || !r.data.length){ toast("⚠️ Este cliente lo cargó otra persona y no podés modificar sus datos. Seguí con la venta y pedile al administrador que los corrija."); return; }
    if(modalModo==="venta" && clienteActual) Object.assign(clienteActual,datos);
    const reg=CLIENTES.find(x=>x.id===editId); if(reg) Object.assign(reg,{nombre:datos.nombre,apellido:datos.apellido,dni:datos.dni,tel:datos.tel,mail:datos.mail,provincia:datos.provincia,localidad:datos.localidad,domicilio:datos.domicilio});
    /* Las entregas van antes de la copia a las ventas: esa copia es la que
       dispara el respaldo en la planilla, y tiene que salir con la fecha nueva. */
    for(const ch of ent.cambios){
      if(await guardarCampo('ventas', ch.v.nro, {entrega:ch.nueva}, "la entrega de la venta #"+ch.v.nro)) aplicarEntregaVenta(ch);
      else entregasMal.push(ch.v.nro);
    }
    /* Sin esto, la lista de Ventas seguía mostrando el nombre y la localidad viejos. */
    if(reg && VENTAS.some(x=>x.clienteId===editId)){
      aplicarClienteEnVentas(reg);
      copiarClienteEnVentas(reg)
        .then(()=>respaldarVentasDelCliente(editId))
        .catch(ex=>toast("⚠️ El cliente se guardó, pero no se actualizó en sus ventas: "+(ex.message||ex)));
    }
  } else {
    const id = await altaDeCliente(fila);
    if(id==null) return;                       // el aviso ya lo dio altaDeCliente
    CLIENTES.push({id,nombre:datos.nombre,apellido:datos.apellido,dni:datos.dni,tel:datos.tel,mail:datos.mail,provincia:datos.provincia,localidad:datos.localidad,domicilio:datos.domicilio,saldo:0,activo:true});
    if(modalModo==="venta") clienteActual={id,...datos};
  }
  cerrarModal();
  if(modalModo==="venta"){ renderClienteBox(); toast("✅ Cliente guardado"); return; }
  viewClientes();
  if(entregasMal.length) toast(`⚠️ El cliente se guardó, pero NO se pudo cambiar la entrega de la venta #${entregasMal.join(", #")}`);
  else toast(ent.cambios.length ? "✅ Cliente y fecha de entrega guardados" : "✅ Cliente guardado");
}

/* ---- Alta de cliente: devuelve el número de ficha nuevo, o null si falló ----
   Va por la función `aura_crear_cliente` de la base. El alta directa pedía la
   ficha recién creada en el mismo paso (`.insert().select()`), y desde que el
   vendedor solo puede leer sus propios clientes eso lo hacía chocar contra la
   regla de lectura: "new row violates row-level security policy for table
   clientes" — el cliente no se cargaba y no se podía vender.
   Si la función todavía no está en la base (falta correr
   `arreglo_2026-09_alta_clientes_vendedor.sql`), seguimos con el alta de
   siempre, que funciona para Maestro y Administrador. */
async function altaDeCliente(fila){
  const r = await SB.rpc('aura_crear_cliente', {
    p_nombre:fila.nombre, p_apellido:fila.apellido, p_dni:fila.dni, p_telefono:fila.telefono,
    p_email:fila.email, p_provincia:fila.provincia, p_localidad:fila.localidad, p_domicilio:fila.domicilio
  });
  if(!r.error) return r.data;
  const faltaLaFuncion = r.error.code==='PGRST202' || r.error.code==='42883' || /aura_crear_cliente/i.test(r.error.message||'');
  if(!faltaLaFuncion){ await avisarErrorCliente(r.error); return null; }
  let {data,error} = await SB.from('clientes').insert(fila).select().single();
  /* El permiso de entrada dura una hora y el celular, con la pantalla
     bloqueada, no siempre llega a renovarlo solo: el pedido sale "sin
     usuario" y la base lo rechaza aunque la persona esté trabajando. Antes de
     darle un error, renovamos el permiso y lo intentamos una vez más. El
     primer intento no dejó nada escrito (la base rechaza la fila entera), así
     que no se duplica el cliente. */
  if(error && esRechazoDePermiso(error) && await renovarPermiso()){
    ({data,error} = await SB.from('clientes').insert(fila).select().single());
  }
  if(error){ await avisarErrorCliente(error); return null; }
  return data.id;
}

/* ¿La base rechazó por permisos (y no por un dato mal cargado)? */
function esRechazoDePermiso(err){
  return !!err && (err.code==='42501' || /row-level security|violates row/i.test(err.message||''));
}

/* Renueva el permiso de entrada. Devuelve true solo si quedó una sesión
   usable; si la persona ya no tiene sesión guardada, no hay nada que renovar. */
async function renovarPermiso(){
  try{
    const {data,error} = await SB.auth.refreshSession();
    return !error && !!(data && data.session);
  }catch(_){ return false; }
}

/* ---- El aviso cuando la base rechaza el alta ----
   "new row violates row-level security policy for table clientes" no le dice
   nada a quien está vendiendo, y las dos causas reales tienen arreglos muy
   distintos: o el pedido salió sin sesión (se cayó mientras cargaba la venta)
   o la base ya no lo reconoce como usuario habilitado (perfil desactivado
   mientras trabajaba). Lo traducimos para que se sepa a quién avisarle.
   Ojo: no mandamos al login solo, porque se perdería la venta a medio cargar. */
async function avisarErrorCliente(err){
  if(!esRechazoDePermiso(err)){ toast("⚠️ Error al guardar el cliente: "+(err.message||err)); return; }
  let haySesion=false;
  try{ const {data} = await SB.auth.getSession(); haySesion = !!(data && data.session); }catch(_){}
  if(!haySesion){
    toast("⚠️ Se cortó tu sesión, por eso no se guardó el cliente. Anotá los datos, volvé a entrar al sistema y cargá la venta de nuevo.");
  }else{
    toast("⚠️ La base no te deja cargar clientes: puede que tu usuario esté desactivado. Avisale al Maestro antes de seguir con la venta.");
  }
}

/* ---- ¿Ese DNI ya está cargado? (vendedores) ----
   El vendedor solo tiene en memoria los clientes de las ventas que ve, así que
   el aviso de DNI repetido se lo pregunta a la base (aura_cliente_por_dni).
   Si lo encuentra, suma esa ficha a CLIENTES para que "Usar este cliente"
   funcione igual que siempre. */
async function buscarClientePorDni(dni){
  try{
    const {data,error}=await SB.rpc('aura_cliente_por_dni',{p_dni:dni});
    if(error || !data || !data.length) return null;
    const r=data[0];
    let c=CLIENTES.find(x=>x.id===r.id);
    if(!c){
      c={id:r.id,nombre:r.nombre,apellido:r.apellido||'',dni:r.dni,tel:r.telefono,mail:r.email,provincia:r.provincia,localidad:r.localidad,domicilio:r.domicilio||'',saldo:0,activo:true};
      CLIENTES.push(c);
    }
    return c;
  }catch(_){ return null; }
}
const _chequearDniExistente = window.chequearDniExistente;
const _dniConsultados = new Set();
window.chequearDniExistente = function(){
  _chequearDniExistente();
  if(!restringeVentas()) return;            // los demás roles ya tienen todos los clientes
  const dniDe = () => String(($("#cDni")||{}).value||'').replace(/\D/g,'');
  const dni = dniDe();
  if(dni.length<7 || _dniConsultados.has(dni) || ($("#cliExiste")||{}).innerHTML) return;
  _dniConsultados.add(dni);
  buscarClientePorDni(dni).then(c=>{ if(c && dniDe()===dni) _chequearDniExistente(); });
};

/* ---- Equipo de ventas ----
   Para el vendedor, las cantidades salen de la base (aura_ranking): en su
   computadora solo están sus ventas y las de la última semana. Si la función
   todavía no existe (no se corrió la migración), la base le sigue mandando
   todas las ventas y se cuentan en memoria como siempre. */
const _viewRanking = window.viewRanking;
window.viewRanking = async function(){
  RANKING_REMOTO = null;
  if(restringeVentas()){
    const hoy = new Date();
    try{
      const {data,error} = await SB.rpc('aura_ranking',{p_anio:hoy.getFullYear(), p_mes:hoy.getMonth()+1});
      if(!error && Array.isArray(data)) RANKING_REMOTO = data;
    }catch(_){}
    if(vistaActual!=='ranking') return;     // se fue a otra pestaña mientras esperaba
  }
  _viewRanking();
};

/* ---- Guardado: PRODUCTO (alta/edición, con costo y descuento de stock) ---- */
window.guardarProducto = async function(id){
  const nombre=$("#pNombre").value.trim(), cat=$("#pCat").value, precioRaw=$("#pPrecio").value, desc=$("#pDesc").value.trim(), stockRaw=$("#pStock").value.trim();
  const costoRaw=$("#pCosto").value, descStock=$("#pDescStock").value==='si';
  let falta=false; [["pNombre",!nombre],["pCat",!cat],["pPrecio",precioRaw===""||isNaN(+precioRaw)]].forEach(([i,b])=>{$("#"+i).classList.toggle("err",b); if(b)falta=true;});
  if(falta){ toast("⚠️ Completá nombre, categoría y un precio válido"); return; }
  const precio=+precioRaw;
  const costo=(costoRaw===""||isNaN(+costoRaw))?0:+costoRaw;
  const stock=stockRaw===""?"No Desc":stockRaw;
  const fila={nombre,descripcion:desc,categoria:cat,precio,costo,stock:String(stock),descuenta_stock:descStock};
  if(id!=null){ const r=await SB.from('productos').update(fila).eq('id',id); if(r.error){ toast("⚠️ Error: "+r.error.message); return; } Object.assign(PRODUCTOS.find(x=>x.id===id),{nombre,desc,cat,precio,costo,stock,descStock}); auditar("Producto modificado","producto",id,nombre); }
  else { const {data,error}=await SB.from('productos').insert({...fila,activo:true}).select().single(); if(error){ toast("⚠️ Error: "+error.message); return; } PRODUCTOS.push({id:data.id,nombre,desc,cat,precio,costo,stock,descStock,activo:true}); auditar("Producto creado","producto",data.id,nombre); }
  cerrarModal(); viewProductos(); toast("✅ Producto guardado");
};

/* ---- Activar/Inactivar y cambios de estado (envuelven la función original) ----
   Todas usan guardarCampo(): si la base rechaza el cambio por permisos, no
   devuelve error pero tampoco toca ninguna fila, así que hay que mirar las
   filas afectadas y avisar. Antes esto se perdía en silencio y la pantalla
   mostraba un cambio que en realidad nunca se guardó. */
async function guardarCampo(tabla, id, campos, queEs){
  try{
    const r=await SB.from(tabla).update(campos).eq('id',id).select('id');
    if(r.error) throw r.error;
    if(!r.data || !r.data.length) throw new Error("no tenés permiso");
    return true;
  }catch(ex){
    toast("⚠️ No se pudo guardar "+queEs+": "+(ex.message||ex)+". Volvé a entrar para ver los datos reales.");
    return false;
  }
}

const _toggleProducto=window.toggleProducto;
window.toggleProducto=function(id){ _toggleProducto(id); const p=PRODUCTOS.find(x=>x.id===id); if(p) guardarCampo('productos',id,{activo:p.activo},"el producto"); };

const _toggleCliente=window.toggleCliente;
window.toggleCliente=function(id){ _toggleCliente(id); const c=CLIENTES.find(x=>x.id===id); if(c) guardarCampo('clientes',id,{activo:c.activo},"el cliente"); };

const _guardarEstadoVenta=window.guardarEstadoVenta;
window.guardarEstadoVenta=function(nro){ _guardarEstadoVenta(nro); const v=VENTAS.find(x=>x.nro===nro); if(v) guardarCampo('ventas',nro,{estado:v.estado},"el estado de la venta #"+nro).then(ok=>{ if(ok){ sincronizarChofer(nro); respaldarEnSheet(nro); } }); };

const _confirmarCancelarVenta=window.confirmarCancelarVenta;
window.confirmarCancelarVenta=function(nro){
  _confirmarCancelarVenta(nro);
  guardarCampo('ventas',nro,{cancelada:true},"la cancelación de la venta #"+nro).then(ok=>{
    /* Si no se pudo cancelar en la base, deshacemos en pantalla: si no, los
       reportes y el listado mostrarían como cancelada una venta que sigue viva. */
    if(!ok){ const v=VENTAS.find(x=>x.nro===nro); if(v){ v.cancelada=false; renderTablaVentas(); } }
    else respaldarEnSheet(nro);
  });
};

/* ---- Catálogos (reemplazan la lista completa en la base) ---- */

/* Estados: primero se escriben los que quedan y DESPUÉS se borran los que ya
   no están (la regla de la casa: insertar antes de borrar). Antes vaciaba la
   tabla y recién entonces insertaba: si ese insert fallaba — sin internet, un
   nombre repetido, la policy de RLS con un rol que no puede escribir — la
   tabla `estados` quedaba VACÍA y al recargar no había ningún estado, ni para
   la columna Estado ni para los choferes.
   `estados.nombre` es unique, así que el upsert por nombre actualiza color y
   orden de los que ya existían y crea los nuevos. Renombrar un estado = se
   crea el nombre nuevo y se borra el viejo (las ventas guardan el texto del
   estado, no el id: de eso avisa guardarEstados en index.html). */
const _guardarEstados=window.guardarEstados;
window.guardarEstados=async function(){
  const previos = ESTADOS.map(e=>({...e}));
  if(_guardarEstados()===false) return false;   // frenó una validación: no tocamos la base
  const quedan = ESTADOS.map((e,i)=>({nombre:e.nombre, color:e.color, orden:i+1}));
  let yaEscribio = false;
  try{
    const up = await SB.from('estados').upsert(quedan, {onConflict:'nombre'});
    if(up.error) throw up.error;
    yaEscribio = true;
    const actuales = await SB.from('estados').select('id,nombre');
    if(actuales.error) throw actuales.error;
    const vivos = new Set(quedan.map(e=>e.nombre));
    const sobran = (actuales.data||[]).filter(r=>!vivos.has(r.nombre)).map(r=>r.id);
    if(sobran.length){
      const del = await SB.from('estados').delete().in('id', sobran);
      if(del.error) throw del.error;
    }
    return true;
  }catch(ex){
    /* Dejamos la pantalla como estaba: nadie tiene que seguir trabajando con
       una lista que la base no tiene. */
    ESTADOS.length=0; previos.forEach(e=>ESTADOS.push(e));
    toast(yaEscribio
      ? "⚠️ Los estados quedaron a medio guardar ("+ex.message+"). Recargá la página y fijate cómo quedó la lista."
      : "⚠️ No se pudieron guardar los estados: "+ex.message+". Quedó la lista anterior.");
    if(vistaActual==="ventas") viewVentas();
    else if(vistaActual==="choferes") viewChoferes();
    return false;
  }
};

const _guardarCategorias=window.guardarCategorias;
window.guardarCategorias=async function(){ _guardarCategorias(); try{ await SB.from('categorias').delete().neq('id',-1); await SB.from('categorias').insert(CATEGORIAS.map((c,i)=>({nombre:c,orden:i+1}))); }catch(ex){ toast("⚠️ Error guardando categorías: "+ex.message); } };

/* ---- Usuarios: perfil, rol, estado y contraseña ----
   `perfiles` es de solo lectura desde el navegador y las contraseñas viven en
   Supabase Auth: todo esto pasa por las funciones de servidor, que validan
   Maestro y usan la clave secreta. */
async function apiUsuarios(ruta, payload){
  const { data:{ session } } = await SB.auth.getSession();
  const r = await fetch(ruta, {
    method:'POST',
    headers:{'Content-Type':'application/json','Authorization':'Bearer '+(session?session.access_token:'')},
    body: JSON.stringify(payload)
  });
  let j={}; try{ j=await r.json(); }catch(_){}
  if(!r.ok || !j.ok) throw new Error(j.error || 'No se pudo completar la operación');
  return j;
}

const _toggleUsuario=window.toggleUsuario;
window.toggleUsuario=async function(i){
  if(!puede('gestionar_usuarios')){ toast("No tenés permiso para gestionar usuarios"); return; }
  const u=USUARIOS[i]; if(!u) return;
  if(!u.id){ toast("⚠️ Este usuario todavía no existe en la base"); return; }
  try{ await apiUsuarios('/api/editar-usuario', {id:u.id, activo:!u.activo}); }
  catch(ex){ toast("⚠️ No se pudo guardar: "+ex.message); return; }
  _toggleUsuario(i);   // la pantalla se actualiza recién cuando la base confirmó
};

window.guardarUsuario=async function(i){
  const nombre=$("#uNombre").value.trim(), ap=$("#uAp").value.trim(), user=$("#uUser").value.trim(), rol=$("#uRol").value, activo=$("#uActivo").value==="1";
  if(!nombre||!ap||!user){ toast("⚠️ Completá nombre, apellido y usuario"); return; }
  if(i!=null){
    const u=USUARIOS[i];
    if(!u.id){ toast("⚠️ Este usuario todavía no existe en la base"); return; }
    const pass=$("#uPass").value;
    if(pass && pass.length<6){ $("#uPass").classList.add("err"); toast("⚠️ La contraseña tiene que tener al menos 6 caracteres"); return; }
    toast("Guardando…");
    let j;
    try{ j=await apiUsuarios('/api/editar-usuario', {id:u.id, nombre, apellido:ap, usuario:user, rol, activo, password:pass||undefined}); }
    catch(ex){ toast("⚠️ "+ex.message); return; }
    Object.assign(u,{nombre,ap,user:j.usuario||user,rol,activo});
    auditar("Usuario modificado","usuario",u.user,`${nombre} ${ap} · ${rol}${j.passwordCambiada?' · contraseña nueva':''}`);
    cerrarModal(); viewUsuarios();
    toast(j.passwordCambiada?"✅ Usuario actualizado · contraseña nueva":"✅ Usuario actualizado");
  } else {
    const pass = $("#uPass").value;
    if(!pass){ $("#uPass").classList.add("err"); toast("⚠️ Asigná una contraseña"); return; }
    if(pass.length<6){ $("#uPass").classList.add("err"); toast("⚠️ La contraseña tiene que tener al menos 6 caracteres"); return; }
    const userNorm = user.toLowerCase().replace(/\s+/g,'-');
    if(!/^[a-z0-9._-]+$/.test(userNorm)){ $("#uUser").classList.add("err"); toast("⚠️ El usuario solo puede tener letras, números, puntos o guiones (sin espacios ni acentos)"); return; }
    const email = userNorm+'@aura.local';
    const { data:{ session } } = await SB.auth.getSession();
    toast("Creando usuario…");
    let j;
    try{
      const r = await fetch('/api/crear-usuario', { method:'POST', headers:{'Content-Type':'application/json','Authorization':'Bearer '+(session?session.access_token:'')}, body: JSON.stringify({ email, password:pass, nombre, apellido:ap, usuario:userNorm, rol }) });
      j = await r.json();
      if(!r.ok){ toast("⚠️ "+(j.error||'No se pudo crear el usuario')); return; }
    }catch(ex){ toast("⚠️ Error de conexión al crear el usuario"); return; }
    USUARIOS.push({ id:j.id, nombre, ap, user:userNorm, rol, activo:true, pass:'••••' });
    auditar("Usuario creado","usuario",userNorm,`${nombre} ${ap} · ${rol}`);
    cerrarModal(); viewUsuarios(); toast("✅ Usuario creado");
  }
};


/* ---- Estado en línea (columna Estado): persistir en la base ---- */
const _cambiarEstadoInline = window.cambiarEstadoInline;
window.cambiarEstadoInline = function(nro, val){
  const previo = (VENTAS.find(x=>x.nro===nro)||{}).estado;
  _cambiarEstadoInline(nro, val);
  const v = VENTAS.find(x=>x.nro===nro);
  if(v && v.estado===val){
    guardarCampo('ventas',nro,{estado:val},"el estado de la venta #"+nro).then(ok=>{
      if(!ok && previo!=null){ v.estado=previo; renderTablaVentas(); }
      else { sincronizarChofer(nro).then(okCh=>{ if(!okCh && previo!=null){ v.estado=previo; guardarCampo('ventas',nro,{estado:previo},"el estado de la venta #"+nro); renderTablaVentas(); } }); respaldarEnSheet(nro); }
    });
  }
};

/* ---- Confirmar cobros (lista de trabajo): resincroniza pagos + saldo y manda SOLO el remito si se pidió ---- */
const _confirmarCobros = window.confirmarCobros;
window.confirmarCobros = async function(nro){
  const mailEl=$("#cobMail"); const enviar=!!(mailEl && mailEl.checked);
  _confirmarCobros(nro);   // aplica en memoria + audita + cierra modal + toast
  const v=VENTAS.find(x=>x.nro===nro); if(!v) return;
  try{
    /* Insertamos los pagos nuevos ANTES de borrar los viejos: si el insert
       falla, los cobros originales siguen en la base (antes se perdían). */
    const {data:viejos}=await SB.from('pagos').select('id').eq('venta_id', nro);
    if(v.pagos && v.pagos.length){
      const r=await SB.from('pagos').insert(v.pagos.map(p=>({
        venta_id:nro, monto:p.monto, metodo:p.metodo, fecha:p.fecha, usuario:p.usuario,
        /* `monto` va siempre en pesos; estos tres son el respaldo de cómo se
           llegó a ese número cuando el cobro se hizo en dólares. */
        moneda:(p.usd>0&&p.cotiz>0)?'USD':'ARS',
        usd:(p.usd>0?p.usd:null), cotizacion:(p.cotiz>0?p.cotiz:null),
        /* Los pagos se borran y se vuelven a insertar, así que hay que reponer
           quién los cobró y si ya los rindió: sin esto, confirmar un cobro le
           borraba la deuda al chofer sin que nadie hubiera rendido nada. */
        chofer:(p.chofer||null), rendido:(p.rendido===true),
        rendido_fecha:(p.rendido_fecha||null), rendido_por:(p.rendido_por||null)
      })));
      if(r.error) throw r.error;
    }
    if(viejos && viejos.length){
      const rd=await SB.from('pagos').delete().in('id', viejos.map(x=>x.id));
      if(rd.error) throw rd.error;
    }
    const r2=await SB.from('ventas').update({saldo:v.saldo, nota_cobros:v.notaCobros||null}).eq('id', nro);
    if(r2.error) throw r2.error;
    respaldarEnSheet(nro);
  }catch(ex){
    toast("⚠️ Guardado en pantalla, pero error guardando en la base: "+(ex.message||ex));
    return;   // sin guardar no mandamos un comprobante con datos que no coinciden
  }
  if(enviar){
    const c=CLIENTES.find(x=>x.id===v.clienteId)||{};
    if(!c.mail){ toast("⚠️ El cliente no tiene email cargado"); return; }
    toast("Enviando comprobante…");
    try{
      const j=await enviarRemito({nro, soloRemito:true, tipo:'cobro'});
      toast("✅ Comprobante enviado a "+(j.email||c.mail));
    }catch(ex){ toast("⚠️ "+(ex.message||'No se pudo enviar el comprobante')); }
  }
};

/* HISTORIAL DE ESTA DECISIÓN — leer antes de tocar la sesión.
   · 2026-08-02: se había puesto restauración automática de sesión y se quitó,
     porque en una computadora compartida el siguiente en abrir el sistema
     entraba con el usuario del anterior (un vendedor entrando como Maestro).
   · 2026-08-07: la dueña pidió volver a tenerla, pero resuelta de otra forma
     para no repetir ese problema. Ahora la sesión se guarda SOLO si la persona
     tilda "Mantener sesión iniciada" (en la computadora compartida se deja sin
     tildar), y ADEMÁS se cierra sola a las 2 horas sin uso.
   La implementación está al principio y al final de este archivo. Lo que no hay
   que hacer es dejar la sesión guardada para todos y sin corte por inactividad:
   eso es exactamente lo que hubo que revertir en agosto. */

/* ====== ARRANQUE: retomar la sesión y vigilar la inactividad ==============
   Si quedó una sesión guardada (tilde "Mantener sesión iniciada") y no pasaron
   más de 2 horas sin uso, entramos derecho sin pedir la contraseña. */
window.addEventListener('load', async function(){
  /* Dejamos el tilde como lo eligió la última vez en esta computadora. */
  const chk = $("#logRecordar"); if(chk) chk.checked = recordarActivo();

  try{
    if(sesionVencida()){
      try{ await SB.auth.signOut(); }catch(_){}
      try{ localStorage.removeItem(ACTIVIDAD_KEY); }catch(_){}
      return;
    }
    const {data:{session}} = await SB.auth.getSession();
    if(!session || !session.user) return;                 // no hay sesión: login normal
    const {data:perfil} = await SB.from('perfiles').select('*').eq('id',session.user.id).single();
    if(!perfil || perfil.activo===false){ try{ await SB.auth.signOut(); }catch(_){} return; }
    await abrirApp(perfil);
  }catch(_){ /* si algo falla, simplemente queda la pantalla de entrada */ }
});

/* Cada acción de la persona corre el reloj. Anotamos como mucho una vez cada
   30 segundos para no estar escribiendo todo el tiempo.
   OJO con el orden: primero hay que ver si la sesión YA venció y recién
   después correr el reloj. Al revés (como estaba antes), el primer toque al
   volver a una pestaña que quedó abierta toda la noche borraba el
   vencimiento: la sesión vencida no se cerraba nunca y se seguía navegando
   con los datos de hace horas, sin que nada avisara. */
let _ultimaMarca = 0;
function adentroDelSistema(){ const a=$("#appWrap"); return !!a && a.style.display !== "none"; }
['click','keydown','touchstart','scroll'].forEach(function(ev){
  document.addEventListener(ev, function(){
    if(adentroDelSistema() && sesionVencida()){ cerrarPorInactividad(); return; }
    const ahora = Date.now();
    if(ahora - _ultimaMarca < 30000) return;
    _ultimaMarca = ahora; marcarActividad();
  }, {passive:true});
});

/* ---- Traer de nuevo los datos de la base ----
   La pantalla trabaja en memoria: sin esto, una pestaña abierta muestra lo que
   había cuando se entró. Se usa desde el botón 🔄 y al volver a la pestaña. */
let _refrescando = false;
window.refrescarDatos = async function(manual){
  if(!adentroDelSistema() || _refrescando) return;
  /* No redibujamos encima de algo a medio hacer: se perdería. */
  const trabajo = hayTrabajoEnCurso();
  if(trabajo){ if(manual) toast(`⚠️ No actualizo ahora: tenés ${trabajo}. Terminala y volvé a tocar 🔄`); return; }
  if(sesionVencida()){ await cerrarPorInactividad(); return; }
  _refrescando = true;
  const btn = $("#btnRefrescar"); if(btn) btn.classList.add("cargando");
  try{
    const {data:{session}} = await SB.auth.getSession();
    if(!session || !session.user){
      volverAlLogin("Se cerró tu sesión. Ingresá de nuevo para ver los datos al día.");
      return;
    }
    await cargarTodo();
    marcarActividad();
    nav(vistaActual);
    if(manual) toast("✅ Datos actualizados");
  }catch(ex){
    if(manual) toast("⚠️ No se pudieron actualizar los datos: "+(ex.message||ex));
  }finally{
    _refrescando = false;
    const b = $("#btnRefrescar"); if(b) b.classList.remove("cargando");
  }
};

/* ---- Volver a una pestaña que quedó abierta ----
   Es el caso de todos los días: se deja el sistema abierto, se vuelve horas
   después y lo que se ve es viejo. Si la sesión venció, se cierra; si sigue
   viva, se traen los datos de nuevo solos. */
function alVolverALaPestania(){
  if(!adentroDelSistema()) return;
  if(sesionVencida()){ cerrarPorInactividad(); return; }
  if(Date.now() - (DATOS_CARGADOS_EN||0) > 60000) refrescarDatos(false);
}
document.addEventListener('visibilitychange', function(){
  if(document.visibilityState === 'visible') alVolverALaPestania();
});
window.addEventListener('focus', alVolverALaPestania);
/* En el celular, al volver el navegador restaura la página tal cual estaba
   (sin volver a cargarla): esto es lo único que avisa de esa vuelta. */
window.addEventListener('pageshow', function(e){ if(e.persisted) alVolverALaPestania(); });

/* Control cada minuto: si venció, cierra sola. */
setInterval(function(){
  const app = $("#appWrap");
  if(!app || app.style.display === "none") return;   // no hay nadie adentro
  if(sesionVencida()) cerrarPorInactividad();
}, 60000);

/* ====== CHOFERES: asignación, cobros y rendición ==========================
   El chofer se guarda en un campo propio (ventas.chofer), NO en el estado.
   Se completa solo a partir del estado, con estas reglas:
     "En camino Omar"       -> chofer = Omar
     "Procesando pedido"    -> chofer = vacío (todavía no salió)
     "Entregado al cliente" -> se MANTIENE el que tenía
   La última es la importante: al entregar, el chofer recién ahí tiene la plata
   en la mano, así que la venta tiene que seguir en su cuenta corriente.

   El nombre se recorta del estado TAL CUAL está escrito. Antes se pasaba todo
   a minúsculas y se recapitalizaba la primera letra, lo que andaba sólo con
   choferes de una palabra: "En camino Tío Lucas" guardaba "Tío lucas", y como
   listaChoferes() (index.html) lee "Tío Lucas" del estado, los dos nombres no
   coincidían — la hoja de ruta y la cuenta corriente de ese chofer quedaban
   siempre vacías aunque tuviera ventas y plata. Para los choferes de una
   palabra el resultado es el mismo que antes. */
function choferSegunEstado(estado, choferActual){
  const txt = String(estado||"").trim();
  const m = txt.match(/^en camino\s+(.+)$/i);
  if(m) return m[1].trim();
  const e = txt.toLowerCase();
  if(e.includes("procesando") || e.includes("presupuesto")) return null;
  return choferActual || null;   // entregado / post venta: no se toca
}

/* Guarda el chofer que corresponde al estado nuevo. Devuelve false si había
   plata cobrada sin rendir y por eso NO conviene sacarle la venta al chofer. */
async function sincronizarChofer(nro){
  const v = VENTAS.find(x=>x.nro===nro); if(!v) return true;
  const nuevo = choferSegunEstado(v.estado, v.chofer);
  if(nuevo === (v.chofer||null)) return true;
  /* Resguardo: si el chofer ya cobró plata de esta venta y no la rindió, no
     lo dejamos desaparecer en silencio; eso es plata real que alguien tiene. */
  const cobradoSinRendir = (v.pagos||[]).some(p=>p.chofer && p.chofer===v.chofer && !p.rendido);
  if(cobradoSinRendir && nuevo !== v.chofer){
    toast(`⚠️ ${v.chofer} ya cobró plata de la venta #${nro} y no la rindió. Rendila primero.`);
    return false;
  }
  const r = await SB.from('ventas').update({chofer:nuevo}).eq('id',nro).select('id');
  if(r.error || !r.data || !r.data.length){ toast("⚠️ No se pudo asignar el chofer de la venta #"+nro); return false; }
  v.chofer = nuevo;
  return true;
}

/* Registrar lo que el chofer cobró de cada cliente. Cada cobro entra como un
   pago normal de la venta (así el saldo del cliente baja solo) pero marcado
   con el chofer y sin rendir: eso es lo que arma su cuenta corriente. */
window.guardarCobrosChofer = function(){
  return unSoloGuardado('cobrosChofer', '#btnGuardarCobrosChofer', async function(){
    const ch = chofSel;
    const aCargar = cobrosChofer.filter(c=>Number(c.cobro||0) > 0);
    if(!aCargar.length){ toast("⚠️ No cargaste ningún cobro"); return; }
    const hoy = hoyISO();
    try{
      for(const c of aCargar){
        const v = VENTAS.find(x=>x.nro===c.nro); if(!v) continue;
        const monto = Math.min(Number(c.cobro||0), Number(v.saldo||0));
        if(monto <= 0) continue;
        const ins = await SB.from('pagos').insert({
          venta_id:c.nro, monto, metodo:'Efectivo (chofer)', fecha:hoy,
          usuario:nombreUsuario(), chofer:ch, rendido:false
        }).select('id').single();
        if(ins.error) throw ins.error;
        const nuevoSaldo = Math.max(0, Number(v.saldo||0) - monto);
        const up = await SB.from('ventas').update({saldo:nuevoSaldo}).eq('id',c.nro).select('id');
        if(up.error) throw up.error;
        if(!up.data || !up.data.length) throw new Error("no tenés permiso para actualizar la venta #"+c.nro);
        v.saldo = nuevoSaldo;
        v.pagos = v.pagos || [];
        v.pagos.push({id:ins.data.id, monto, metodo:'Efectivo (chofer)', fecha:hoy,
                      usuario:nombreUsuario(), chofer:ch, rendido:false, rendido_fecha:null, rendido_por:''});
        respaldarEnSheet(c.nro);
      }
      const tot = aCargar.reduce((a,c)=>a+Number(c.cobro||0),0);
      auditar("Cobros de chofer","chofer",ch,`${aCargar.length} venta(s) · ${money(tot)}`);
      cerrarModal(); viewChoferes();
      toast(`✅ Cobros de ${ch} registrados · ${money(tot)}`);
    }catch(ex){
      toast("⚠️ No se pudieron guardar los cobros: "+(ex.message||ex));
      try{ await cargarTodo(); viewChoferes(); }catch(_){}
    }
  });
};

/* Rendición: el chofer entregó la plata. Marca todos sus pagos pendientes
   como rendidos; a partir de ahí salen de la cuenta corriente y pasan al
   historial. Los cierres no se editan. */
window.confirmarRendicion = function(){
  return unSoloGuardado('rendicion', '#btnRendir', async function(){
    const ch = chofSel;
    const pend = pendientesDe(ch);
    if(!pend.length){ toast("No hay nada para rendir"); return; }
    const quien = ($("#rendPor") && $("#rendPor").value.trim()) || nombreUsuario();
    const ahora = new Date().toISOString();
    const ids = pend.map(x=>x.pago.id).filter(Boolean);
    if(ids.length !== pend.length){
      toast("⚠️ Hay cobros sin identificar. Volvé a entrar al sistema y probá de nuevo."); return;
    }
    try{
      const r = await SB.from('pagos')
        .update({rendido:true, rendido_fecha:ahora, rendido_por:quien})
        .in('id', ids).select('id');
      if(r.error) throw r.error;
      if(!r.data || r.data.length !== ids.length) throw new Error("no tenés permiso para cerrar la rendición");
      const tot = pend.reduce((a,x)=>a+Number(x.pago.monto||0),0);
      pend.forEach(({pago})=>{ pago.rendido=true; pago.rendido_fecha=ahora; pago.rendido_por=quien; });
      auditar("Rendición de chofer","chofer",ch,`${money(tot)} · ${pend.length} cobro(s) · recibió ${quien}`);
      cerrarModal(); viewChoferes();
      toast(`✅ ${ch} rindió ${money(tot)} · cuenta en cero`);
    }catch(ex){
      toast("⚠️ No se pudo cerrar la rendición: "+(ex.message||ex));
      try{ await cargarTodo(); viewChoferes(); }catch(_){}
    }
  });
};
