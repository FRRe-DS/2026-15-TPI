import styles from "./IlustracionRecorrido.module.css";

/**
 * Imagen decorativa que ocupa el lugar del mapa: calles, un auto y el destino.
 * `avance` (0 a 1) solo ubica el auto según la etapa; no representa coordenadas.
 */
export function IlustracionRecorrido({
  avance = 0.35,
  compacta = false,
}: {
  avance?: number;
  compacta?: boolean;
}) {
  const x = 34 + Math.min(1, Math.max(0, avance)) * 218;
  return (
    <svg className={compacta ? `${styles.mapa} ${styles.compacta}` : styles.mapa}
      viewBox="0 0 340 170" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <rect width="340" height="170" className={styles.fondo} />
      <path className={styles.manzana} d="M18 14h70v38H18zM108 14h96v38h-96zM224 14h98v38h-98zM18 122h96v34H18zM134 122h70v34h-70zM224 122h98v34h-98z" />
      <path className={styles.calle} d="M0 87h340M98 0v170M214 0v170" />
      <path className={styles.ruta} d="M34 87H290" />
      <path className={styles.recorrido} d={`M34 87H${x}`} />
      <circle cx="34" cy="87" r="7" className={styles.origen} />
      <g transform="translate(290 87)">
        <path className={styles.pin} d="M0 0C0 0-15-16-15-27a15 15 0 0 1 30 0C15-16 0 0 0 0z" />
        <circle cx="0" cy="-27" r="5.5" className={styles.pinCentro} />
      </g>
      <g className={styles.auto} style={{ transform: `translate(${x}px, 87px)` }}>
        <rect x="-22" y="-14" width="44" height="28" rx="12" className={styles.sombra} />
        <rect x="-21" y="-12" width="42" height="24" rx="10" className={styles.carroceria} />
        <rect x="-7" y="-9" width="17" height="18" rx="5" className={styles.vidrio} />
        <circle cx="17" cy="-6" r="2.4" className={styles.faro} />
        <circle cx="17" cy="6" r="2.4" className={styles.faro} />
      </g>
    </svg>
  );
}
