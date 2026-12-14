// Each lesson owns an independent example. The full tour follows these in order.
export const STARTER_MODULE = 'starter';
const canvas = '#canvas-container > canvas';
const ribbon = action => '.ribbon-btn[data-action="' + action + '"]';
const step = (id, title, command, text, target, action = id, extras = {}) =>
  ({ id, title, command, text, target, action, ...extras });
const gesture = (id, title, command, text) => step(id, title, command, text, canvas, id, { gesture: id });
const seam = (id, title, text, kind) => step(id, title, 'Pulsa SOL y marca 1 y 2 en modo Tramo.', text, ribbon('tool-weld'), 'seam', { kind });
const lesson = (id, title, desc, group, steps) => ({ id, title, desc, group, steps });
const basics = 'Primeros pasos', model = 'Modelado', joints = 'Uniones', review = 'Revisión y entrega';

export const STARTER_STEPS = Object.freeze([
  step('starter-base','Placa horizontal','Pulsa BASE.','La placa queda centrada en el origen.',ribbon('add-baseplate'),'starterBase',{visual:'base'}),
  step('starter-column','Pilar vertical','Pulsa HEB.','Queda seleccionado el pilar que acabas de crear.',ribbon('add-heb-col'),'starterColumn',{visual:'column'}),
  step('starter-seat','Altura del pilar','Escribe 505 en Y y aplica la transformación.','Y mide la altura del centro. Sumamos medio pilar y media placa.', '#prop-py','starterSeat',{visual:'seat'}),
  step('starter-orbit','Revisa el encuentro','Arrastra el fondo con el botón izquierdo.','Gira hasta ver el borde de la placa.',canvas,'starterOrbit',{visual:'orbit'}),
  step('starter-select','Selecciona la placa','Haz clic en el borde marcado.','Verás las medidas de la placa a la derecha.',canvas,'starterSelect',{visual:'select'}),
  step('starter-plan','Comprueba el centro','Pulsa PLAN.','El perfil del pilar queda dentro del contorno de la placa.',ribbon('view-top'),'starterPlan',{visual:'plan'}),
].map(item => ({...item,hint:item.text})));

export function starterSeatHeight(columnLength, plateHeight, plateThickness) {
  return plateHeight + (columnLength + plateThickness) / 2;
}

export const GUIDE_MODULES = [
  lesson('controls','Moverse en 3D','Ratón, encuadre y menú contextual',basics,[
    gesture('orbit','Gira la cámara','Arrastra el fondo con el botón izquierdo.','Empieza en la zona marcada. Mantén pulsado y mueve el ratón hacia un lado.'),
    gesture('zoom','Acércate y aléjate','Gira la rueda sobre la unión.','Sin pulsar la rueda. El zoom sigue al puntero.'),
    gesture('pan','Desplaza la vista','Pulsa la rueda y arrastra sin soltarla.','Se mueve todo el encuadre. Las piezas conservan su posición.'),
    step('fit','Recupera el modelo','Pulsa la tecla Inicio (Home).','Si te pierdes, Inicio encuadra todo. La tecla F centra la selección.',canvas,'fit',{prompt:'INICIO / HOME'}),
    step('context','Menú de la pieza','Haz clic derecho en el visor.','La viga ya está seleccionada. Aquí puedes duplicar o aislar. Cierra el menú haciendo clic fuera.',canvas,'context',{gesture:'context'}),
    step('duplicate','Copia la viga','Con la viga seleccionada, pulsa Ctrl+D.','El mismo comando está en el menú derecho. La copia queda seleccionada.',canvas,'duplicate',{prompt:'CTRL + D'}),
    step('undo','Deshaz el cambio','Pulsa Deshacer o Ctrl+Z.','La copia desaparece. El modelo original sigue en el visor.','#btn-undo','press'),
    step('redo','Recupera la copia','Pulsa Rehacer o Ctrl+Y.','La copia vuelve a aparecer en el navegador del modelo.','#btn-redo','press'),
  ]),
  lesson('profiles','Perfiles y propiedades','Pilar HEB, longitudes, acero y ejes',basics,[
    step('heb','Crea un pilar','Pulsa HEB.','El nuevo perfil queda seleccionado. Sus propiedades aparecen a la derecha.',ribbon('add-heb-col')),
    step('column-size','Longitud del pilar','Escribe 1200 en Longitud y pulsa Aplicar perfil.','El campo trabaja en milímetros. Mantén la serie HEB y el tamaño 200.','#prop-length','columnSize'),
    step('column-height','Altura sobre el origen','En Posición, escribe 620 en Y y aplica.','El centro sube a 620 mm. El extremo inferior queda a 20 mm del origen.','#prop-py','columnHeight'),
    step('properties','Lee la sección','Abre Propiedades de sección.','El pilar sigue seleccionado. Aquí puedes consultar el área y las inercias.','#properties-panel summary'),
    step('grade','Calidad del acero','Elige S355 JR en Calidad.','La calidad se guarda al elegirla. El color se cambia aparte, en Acabado y color.','#prop-steel-grade'),
    step('paint','Color del perfil','Pulsa el rojo oscuro señalado.','El color se aplica al perfil. La calidad del acero sigue siendo la misma.','[data-color="#991B1B"]','press'),
    step('axes-off','Ejes de la sección','Oculta los ejes de inercia.','Las flechas rojas indican las direcciones locales del perfil.','#inertia-axes-toggle','axesOff'),
    step('axes-on','Muestra los ejes','Pulsa otra vez Ejes inercia.','Si giras el perfil, sus ejes giran con él.','#inertia-axes-toggle','axesOn'),
  ]),
  lesson('starter','Pilar sobre placa','Primer montaje en seis pasos',basics,STARTER_STEPS),
  lesson('precision','Gizmo y encaje','Viga IPE, ejes y unión por vértice',model,[
    step('ipe','Añade una viga','Pulsa IPE.','Partimos de un pilar. La nueva viga queda seleccionada.',ribbon('add-ipe')),
    step('join','Coloca la viga','Escribe Y 820 y Z −600. Aplica la transformación.','Mantén X en 0 y los giros en 0°. El extremo de la IPE llega al ala del pilar.','#prop-py'),
    step('move','Activa el gizmo','Pulsa G o el botón Mover.','La viga sigue seleccionada. Cada flecha desplaza la pieza solo en su eje.','.mt-btn[data-mode="translate"]'),
    step('drag-axis','Traslada la viga','Arrastra una flecha de color y suelta.','La pieza cambia de posición. Arrastrar el fondo solo gira la cámara.',canvas,'dragAxis'),
    step('rotate','Explora el giro','Pulsa R o Girar.','Arrastra un arco de color para girar en torno a ese eje. Las cifras del visor indican el paso angular.','.mt-btn[data-mode="rotate"]','press'),
    step('scale','Explora la escala','Pulsa S o Escalar.','Escala el perfil solo a lo largo de su eje. Para cambiar la sección elige otra talla en Propiedades.','.mt-btn[data-mode="scale"]','press'),
    step('pivot','Elige el punto de origen','Haz clic en la esquina marcada de la placa.','El gizmo queda centrado en la selección. La esquina elegida se usa como referencia para encajar.',canvas,'pivot'),
    step('mate','Une los vértices','Haz clic en la esquina marcada de la otra placa.','El vértice elegido se desplaza hasta el destino. El gizmo sigue centrado; también puedes encajar en una arista. Esc cancela.',canvas,'mate'),
  ]),
  lesson('sections','Vistas y secciones','Planta, alzados, caballera y cortes',model,[
    step('plan','Planta','Pulsa PLAN.','Miras el modelo desde arriba. La cara azul del cubo indica desde dónde miras.',ribbon('view-top')),
    step('front','Alzado','Pulsa ALZ.','Compara las alturas desde la vista frontal.',ribbon('view-front')),
    step('lateral','Lateral','Pulsa LAT.','Comprueba de lado dónde se encuentran la viga y el pilar.',ribbon('view-right')),
    step('iso','Recupera el 3D','Pulsa 3D.','Vuelves a la perspectiva. Arrastra el fondo si quieres mirar desde otro ángulo.',ribbon('view-iso'),'press'),
    step('cavalier','Vista de montaje','Abre 3D MONTAJE.','La proyección en caballera conserva el plano frontal y deja ver la profundidad.','[data-tree-view="view-cavalier"]'),
    step('section-x','Corte de inspección','Abre SECCIÓN A-A.','Es un corte visual. No altera la geometría del perfil.','.tree-view[data-section-id="A"]','sectionX'),
    step('section-size','Caja de sección','Pulsa Planta 3 m².','La caja limita cuánto modelo ves alrededor del corte.','[data-box-area="3"]','sectionSize'),
    step('section-2d','Mira el plano','Pulsa Ver sección 2D.','El editor orienta la cámara con el plano de corte.','[data-view-cut]','press'),
    step('section-save-x','Guarda la vista','Pulsa Guardar corte.','Podrás volver a este encuadre desde la sección A-A.','[data-save-cut]','press'),
  ]),
  lesson('parts','Creador de piezas','Contornos, espesor e inventario',model,[
    step('part-open','Abre el dibujante','Pulsa PIEZA.','Empezamos de frente, en un plano vacío para dibujar la chapa por separado.',ribbon('open-custom-part'),'press'),
    step('part-role','Tipo de pieza','Elige Cartela de apoyo en Tipo.','Puedes modificar el espesor. Aquí lo dejamos en 12 mm.','.part-editor [name="role"]','partRole'),
    step('part-tri','Contorno de apoyo','Pulsa Cartela triangular.','Para dibujarla solo tendrás que marcar dos esquinas.','[data-cad-mode="tri"]','press'),
    step('part-outline','Dibuja el triángulo','Haz clic en 1 y después en 2.','El primer punto forma el ángulo recto. El segundo define el ancho y la altura.','.part-editor__drawing canvas','partOutline'),
    step('part-create','Guarda en el inventario','Pulsa Añadir pieza.','Revisa las medidas del triángulo en el inventario. Aún falta pasarlo al modelo.','.part-editor [data-create]','press'),
    step('part-finish','Lleva la pieza al 3D','Pulsa Cargar al modelo.','Se crea una chapa con espesor que podrás mover y encajar por sus vértices.','.part-editor [data-finish]','press'),
    step('part-view','Inspecciona la chapa','Pulsa 3D y comprueba el canto.','La cartela está en el modelo. Puedes recolocarla con Mover o desde un vértice.',ribbon('view-iso'),'press'),
  ]),
  lesson('cuts','Cortar una viga','Retranqueo, inglete y refuerzo',model,[
    step('cut-open','Prepara el corte','Pulsa CORTE.','La IPE ya está seleccionada. El retranqueo rebaja parte del extremo.',ribbon('open-beam-cut'),'press'),
    step('cut-miter','Corte inclinado','Elige Inglete.','Mira cómo cambia el extremo al variar el ángulo. Todavía es una vista previa.','.beam-cut [data-kind="miter"]','press'),
    step('cut-long','Corte longitudinal','Elige Refuerzo.','Con alturas distintas se forma una cuña. El campo Resultado permite conservar el original.','.beam-cut [data-kind="longitudinal"]','press'),
    step('cut-half','Media sección','Pulsa Dividir a media altura.','Los dos extremos quedan a la misma altura. Mantén el resultado sobre el perfil seleccionado.','.beam-cut [data-half]','press'),
    step('cut-apply','Confirma el recorte','Pulsa Aplicar corte.','La vista previa se convierte en geometría editable. Ctrl+Z deshace el cambio.','.beam-cut [data-apply]','press'),
  ]),
  lesson('weld','Soldadura rígida','Ejemplo de cordones en alas y alma',joints,[
    seam('weld-upper','Ala superior','Elige los dos extremos del tramo. Modelamos un ejemplo de unión rígida. La rigidez requiere comprobación independiente.','upper'),
    seam('weld-lower','Ala inferior','Hemos girado la cámara. Sigue la junta inferior. Esc permite cancelar un primer punto equivocado.','lower'),
    seam('weld-web','Alma de la viga','Completa el ejemplo con el tramo vertical del alma. Para recorrer una junta entera existe el modo Completa.','beam'),
  ]),
  lesson('hinge','Soldadura articulada','Ejemplo de unión por el alma',joints,[
    step('hinge-open','Localiza el alma','Pulsa SOL.','Usaremos la chapa vertical central. En este ejemplo las alas quedan sin soldar. El dibujo por sí solo no garantiza el giro.',ribbon('tool-weld'),'press'),
    seam('hinge-web','Cordón en el alma','Mantén Tramo. El primer clic fija el origen y el segundo termina el cordón.','beam'),
  ]),
  lesson('base','Base con pernos','Perno J y simetría en cuatro esquinas',joints,[
    step('base','Crea una placa','Pulsa BASE.','La placa está horizontal. Verás su cara superior al pasar al siguiente paso.',ribbon('add-baseplate'),'starterBase'),
    step('anchor','Primer perno','Pulsa PERNO y haz clic en el punto marcado.','Colócalo dentro de la placa y separado del centro. Usaremos su posición para crear los demás.',ribbon('add-anchor'),'anchor'),
    step('anchor-align','Repite el perno','Abre Alinear.','El perno está seleccionado. Las opciones sobre placa usan sus ejes locales.','#mt-align-btn','press'),
    step('anchor-four','Cuatro esquinas','Pulsa 4 esquinas.','Los tres pernos nuevos reflejan la posición del primero respecto al centro de la placa.','[data-align-act="symmetry-4"]','press'),
    step('anchor-plan','Comprueba la simetría','Pulsa PLAN.','Verás las cuatro fijaciones distribuidas alrededor del centro. Para editar una, haz clic sobre su cuerpo.',ribbon('view-top'),'press'),
  ]),
  lesson('bolts','Editar un tornillo','Vástago, tuerca y arandelas',joints,[
    step('bolt','Inserta el conjunto','Pulsa TOR y haz clic en el taladro marcado.','La placa de ejemplo ya está perforada. Se crea un tornillo con tuerca y arandelas.',ribbon('add-bolt-set'),'bolt'),
    step('bolt-length','Longitud del vástago','Elige Tornillo, escribe 45 mm y aplica el componente.','Hemos aislado el conjunto para ver sus piezas. Edita la longitud en Componentes.','#prop-fastener-component','boltLength'),
    step('nut','Gira la tuerca','Elige Tuerca y cambia el giro a 30°.','Pulsa Aplicar componente si hace falta. Solo cambia la pieza elegida.','#prop-fastener-component'),
    step('washer','Arandela bajo tuerca','Con la arandela activa, escribe 4 mm de espesor y aplica.','El selector de componentes indica qué pieza estás editando.','#prop-component-thickness'),
    step('remove-part','Retira la arandela','Pulsa Eliminar pieza.','Se conserva el resto del tornillo. Puedes reponer solo esta arandela.','#btn-remove-fastener-part','removePart'),
    step('restore-part','Repón la arandela','Pulsa Reponer pieza.','La arandela recupera sus cotas. Ctrl+Z y Ctrl+Y deshacen y rehacen cambios.','#btn-restore-fastener-part','restorePart'),
    step('head-washer','Arandela de cabeza','Elige Arandela bajo cabeza. Pon 34 mm de diámetro exterior y aplica.','Comprueba que se conserva la otra arandela.','#prop-fastener-component','headWasher'),
  ]),
  lesson('measure','Medir','Distancias, ángulos y superficies',review,[
    step('distance','Distancia','Pulsa DIST y marca 1 y 2.','Espera a que se resalte cada vértice. La cota se expresa en milímetros.',ribbon('measure-dist'),'measure'),
    step('angle','Ángulo','Pulsa ÁNG y marca 1, 2 y 3.','El segundo punto es el vértice del ángulo. El resultado aparece en grados.',ribbon('measure-angle'),'measure'),
    step('area','Superficie','Pulsa ÁREA, marca 1 a 4 y pulsa Enter.','Recorre el borde en orden. Enter cierra el polígono y calcula el área.',ribbon('measure-area'),'measure'),
  ]),
  lesson('aula','Biblioteca y consultas','Nudos, selección de grupos y galería',review,[
    step('library','Inserta un nudo','Abre Biblioteca de nudos y pulsa Insertar en un detalle.','Cada detalle contiene varias piezas editables.','[data-construction-library]'),
    step('library-piece','Selecciona el conjunto','Mantén Ctrl y haz clic sobre una pieza.','Con un clic seleccionas una sola pieza. Con Ctrl seleccionas el conjunto.',canvas,'librarySelect',{gesture:'select'}),
    step('aula-open','Abre el aula','Pulsa AULA.','Al entrar encontrarás el plano de Práctica 1. La documentación está en la barra lateral.',ribbon('open-tutorial'),'press'),
    ...[['notes','Guía técnica','Consulta los esquemas de detalle.'],['tables','Prontuario','Aquí puedes ampliar las tablas de perfiles y tornillería.'],['theory','Teoría','Consulta los conceptos y las referencias.'],['gallery','Galería','Aquí se reúnen las fotos de uniones reales.']].map(([key,title,desc]) =>
      step('aula-'+key,title,'Abre '+title+'.',desc,'.tut-tab[data-tab="tut-'+key+'"]','press')),
    step('aula-photo','Observa un detalle','Abre cualquier foto de la galería.','Amplía la imagen para estudiar las piezas. Esc cierra la ampliación.','#tut-gallery-grid [data-gallery-image]','aulaPhoto'),
    step('aula-quiz','Cuestionario','Abre Cuestionario.','Aquí puedes repasar los conceptos. En esta lección no se guarda ninguna respuesta.','.tut-tab[data-tab="tut-quiz"]','press'),
  ]),
  lesson('render','FOTO y exportación','Acabado, encuadre y archivo PNG',review,[
    step('render-style','Acabado del modelo','Pulsa REAL.','Comprueba el acero y el color. Puedes girar en 3D antes de abrir la cámara.',ribbon('mode-pbr'),'renderStyle'),
    step('render-open','Entra en la cámara','Pulsa FOTO.','La cámara parte de la vista actual. Arrastra para girar o pulsa la rueda para desplazar.',ribbon('open-render-studio'),'renderOpen'),
    step('render-capture','Guarda una toma','Pulsa Capturar toma.','Verás la miniatura en Tomas. Puedes guardar distintos encuadres.','.render-studio [data-action="capture"]','capture'),
    step('render-export','Descarga la imagen','Pulsa Exportar seleccionada.','Se descarga el PNG de la toma elegida. La imagen también se puede adjuntar en el aula.','.render-studio [data-action="export"]','renderExport'),
  ]),
  lesson('delivery','Práctica 1 · Informe final','Rellena la ficha, carga imágenes y exporta el informe',review,[
    step('sheet-camera','Prepara una foto','Pulsa FOTO.','Trabajas con un modelo de ensayo. Tu ficha y tus fotos reales se mantienen separadas.',ribbon('open-render-studio'),'renderOpen'),
    step('sheet-shot','Captura el detalle','Pulsa Capturar toma.','Deja que aparezca la miniatura. No hace falta descargarla para adjuntarla.','.render-studio [data-action="capture"]','capture'),
    step('sheet-close','Vuelve al modelo','Cierra FOTO con la × del estudio.','La toma queda disponible en esta sesión.','.render-studio [data-action="close"]','press'),
    step('sheet-aula','Abre la ficha','Pulsa AULA.','Abre Práctica 1. En este tutorial puedes ensayar con una ficha temporal.',ribbon('open-tutorial'),'press'),
    step('sheet-node','Identifica tu nudo','Elige un número del plano o del desplegable.','Para tu entrega elige el número asignado por tu profesora. En este ensayo puedes usar cualquiera.','#practice-node','node'),
    step('sheet-jump','Baja al formulario','Pulsa Ir a la ficha.','Cada nudo conserva su propia ficha. Puedes añadir tu nombre y grupo.','#practice-go-to-sheet','press'),
    step('sheet-student','Identifica la entrega','Escribe tu nombre y grupo.','En este ejemplo puedes usar «Ana García · Grupo A». En la ficha real este dato es opcional.','#practice-student','example'),
    step('sheet-behavior','Vínculo del nudo','Selecciona un comportamiento de prueba.','Elige el vínculo según tu análisis. Aquí solo ensayamos el uso del formulario.','#practice-behavior','example'),
    step('sheet-path','Camino de cargas','Escribe una nota de prueba en Camino de cargas.','En la ficha describe por dónde pasan las cargas y qué movimientos quedan libres.','#practice-loadPath','example'),
    step('sheet-solution','Piezas y unión','Escribe una nota en Piezas y unión.','En tu entrega identifica las piezas y cómo se conectan sus caras.','#practice-solution','example'),
    step('sheet-order','Secuencia de montaje','Escribe una nota en Secuencia de montaje.','Explica el orden de las operaciones. El indicador deberá marcar 4 de 4.','#practice-assembly','example'),
    step('sheet-photo','Adjunta tu render','Pulsa la miniatura de la toma que hiciste.','Comprueba que aparece en Imágenes adjuntas. Puedes ampliar cada imagen para comprobar el detalle.','#practice-render-shots [data-shot-id]','press'),
    step('sheet-import','Carga una imagen del equipo','Pulsa Subir imágenes y elige un PNG, JPG o WebP.','Comprueba que aparece otra miniatura. «Ver cómo» añade una imagen del modelo de ensayo como archivo de ejemplo.','#practice-import','importPhoto'),
    step('sheet-download','Exporta el informe final','Pulsa Exportar informe.','Abre el HTML descargado. Encontrarás tus datos, los cuatro apartados y todas las imágenes. Pulsa Imprimir / Guardar PDF si quieres una copia en PDF.','#practice-sheet','press'),
  ]),
];

export const GUIDE_CHAPTERS = GUIDE_MODULES.map(mod => mod.title);
export const GUIDE_STEPS = GUIDE_MODULES.flatMap((mod, chapter) => {
  mod.chapters = [chapter];
  for (const item of mod.steps) Object.assign(item, { chapter, module: mod.id });
  return mod.steps;
});
export function stepsForModule(moduleId) {
  return GUIDE_MODULES.find(mod => mod.id === moduleId)?.steps || GUIDE_STEPS;
}
export function guideInstruction(step) { return step.command; }

export function stepProgress(completed, steps = GUIDE_STEPS) {
  return Math.round(100 * steps.filter(step => completed.has(step.id)).length / steps.length);
}

export const PRACTICE_OUTLINE = Object.freeze([[22.5,-85],[100,-85],[100,85],[22.5,85],[4.5,67],[4.5,-67]].map(point=>Object.freeze(point)));

// A closed outline may start at any corner and may be drawn in either direction.
export function matchesPracticeOutline(points, tolerance=.011) {
  if(!Array.isArray(points)||points.length!==PRACTICE_OUTLINE.length)return false;
  return [1,-1].some(direction=>PRACTICE_OUTLINE.some((_,offset)=>points.every((point,i)=>{
    const expected=PRACTICE_OUTLINE[(offset+direction*i+PRACTICE_OUTLINE.length)%PRACTICE_OUTLINE.length];
    return Math.hypot(Number(point.x??point[0])-expected[0],Number(point.y??point[1])-expected[1])<=tolerance;
  })));
}

export function guideMouse(gesture = 'zoom') {
  return `<svg class="guide-mouse guide-mouse--${gesture}" viewBox="0 0 260 112" fill="none" aria-hidden="true">
    <path class="guide-mouse-trail" d="M30 66h50m-10-9 10 9-10 9M186 66h44m-9-9 9 9-9 9"/>
    <g class="guide-mouse-body"><path d="M94 45c0-24 16-37 36-37s36 13 36 37v28c0 24-16 33-36 33s-36-9-36-33Z" fill="var(--guide-surface)" stroke="currentColor" stroke-width="1.7"/>
      <path class="guide-mouse-left" d="M129 10c-20 0-33 13-33 35v8h33Z"/>
      <path class="guide-mouse-right" d="M132 10c20 0 32 13 32 35v8h-32Z"/>
      <path d="M130 12v41m-34 0h68" stroke="currentColor" opacity=".3"/>
      <rect class="guide-mouse-wheel" x="124" y="23" width="12" height="27" rx="6" stroke="currentColor" stroke-width="1.5"/>
      <path class="guide-wheel-ticks" d="M127 29h6m-6 5h6m-6 5h6m-6 5h6" stroke="currentColor" stroke-width="1.5"/>
      <circle class="guide-mouse-pulse" cx="130" cy="36" r="19" stroke="currentColor"/>
    </g><path class="guide-wheel-arrows" d="m121 15 9-8 9 8m-18 42 9 8 9-8" stroke="currentColor" stroke-width="1.8"/>
  </svg>`;
}

export function guideDiagram(kind) {
  const frame='<path d="m98 14 25-5 21 8-25 5ZM98 14v68l21 9V22m25-5v69l-25 5M119 46l78-17 17 8-78 19v12l78-19v13l-78 20-17-8"/>';
  const diagrams={
    frame, dimension:frame+'<path class="guide-dim" d="M78 17v74m-5-69 5-5 5 5m-10 64 5 5 5-5m52-6 80-20"/>',
    axes:'<path d="M99 17h62v10h-25v56h25v10H99V83h25V27H99Z"/><path class="guide-axis-x" d="M78 55h106m-7-5 7 5-7 5"/><path class="guide-axis-y" d="M130 106V5m-5 7 5-7 5 7"/><circle cx="130" cy="55" r="3" fill="currentColor"/><text x="188" y="59" class="guide-axis-x">x</text><text x="139" y="13" class="guide-axis-y">y</text>',
    section:frame+'<path class="guide-cut-plane" d="m75 30 88-20 18 72-88 20Z"/><path class="guide-dim" d="m65 32 21-5m85 60 21-5"/>',
    stiffener:'<path d="M72 12h116v10H72Zm0 79h116v10H72Zm53-69h10v69h-10Z"/><path class="guide-stiffener-fill" d="M146 22h42v69h-42l-11-11V33Z"/><circle cx="146" cy="22" r="3"/><circle cx="188" cy="22" r="3"/><circle cx="188" cy="91" r="3"/><circle cx="146" cy="91" r="3"/>',
    weld:frame+'<path class="guide-weld-line" d="M145 41v29"/><path class="guide-sparks" d="m146 49 14-14m-13 15 21 1m-20 1 12 14m-13-17-4-19m3 20-16-8"/>',
    bolt:'<path d="m112 10 18-7 18 7v12l-18 7-18-7Zm18 19v62m-9-58 18-6m-18 16 18-6m-18 16 18-6m-18 16 18-6m-18 16 18-6m-18 16 18-6"/><ellipse class="guide-bolt-washer" cx="130" cy="38" rx="24" ry="7"/><path class="guide-bolt-nut" d="m111 71 19-7 19 7v13l-19 7-19-7Zm0 0 19 8 19-8m-19 8v12"/><ellipse class="guide-bolt-washer" cx="130" cy="61" rx="24" ry="7"/>',
    aula:'<path d="M54 31h68l8 9 8-9h68v60h-68l-8 9-8-9H54Zm76 9v60M65 43h44m-44 12h44m-44 12h30m52-24h44m-44 12h44m-44 12h30"/><path class="guide-dim" d="m166 12 10 10 19-20"/>',
    render:'<rect x="57" y="18" width="146" height="79" rx="5"/><path d="M67 30h20m-20 0v14m126-14h-20m20 0v14M67 85h20m-20 0V71m126 14h-20m20 0V71"/>'+frame,
  };
  return `<svg class="guide-diagram guide-diagram--${kind}" viewBox="0 0 260 112" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${diagrams[kind]||frame}</svg>`;
}
