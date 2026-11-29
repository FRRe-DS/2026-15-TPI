#!/usr/bin/env python3
"""Genera resúmenes Markdown para GitHub Actions ($GITHUB_STEP_SUMMARY).

Lee reportes estándar de JUnit XML (Pytest / Vitest) y cobertura
(coverage.json de pytest-cov o coverage-summary.json de Vitest v8).
"""

from __future__ import annotations

import argparse
import json
import xml.etree.ElementTree as ET
from pathlib import Path


def _leer_junit(ruta: Path) -> dict[str, object]:
    raiz = ET.parse(ruta).getroot()
    suites = [raiz] if raiz.tag == "testsuite" else list(raiz.findall("testsuite"))

    total = 0
    fallos = 0
    errores = 0
    omitidos = 0
    tiempo = 0.0
    casos_fallidos: list[tuple[str, str]] = []

    for suite in suites:
        total += int(suite.attrib.get("tests", 0))
        fallos += int(suite.attrib.get("failures", 0))
        errores += int(suite.attrib.get("errors", 0))
        omitidos += int(suite.attrib.get("skipped", 0))
        tiempo += float(suite.attrib.get("time", 0.0))

        for caso in suite.findall("testcase"):
            nodo = caso.find("failure")
            if nodo is None:
                nodo = caso.find("error")
            if nodo is not None:
                clase = caso.attrib.get("classname", "")
                nombre = caso.attrib.get("name", "sin-nombre")
                identificador = f"{clase}::{nombre}" if clase else nombre
                mensaje = (nodo.attrib.get("message") or nodo.text or "").strip().splitlines()
                detalle = mensaje[0][:140] if mensaje else "Sin detalle"
                casos_fallidos.append((identificador, detalle))

    aprobados = max(0, total - fallos - errores - omitidos)
    return {
        "total": total,
        "aprobados": aprobados,
        "fallos": fallos,
        "errores": errores,
        "omitidos": omitidos,
        "tiempo": tiempo,
        "casos_fallidos": casos_fallidos,
    }


def _renderizar_junit(ruta: Path) -> list[str]:
    if not ruta.is_file():
        return [f"> ⚠️ No se encontró el reporte JUnit en `{ruta}`."]

    datos = _leer_junit(ruta)
    estado = "PASS" if (datos["fallos"] == 0 and datos["errores"] == 0) else "FAIL"
    lineas = [
        f"**Estado de pruebas:** `{estado}`",
        "",
        "| Total | Aprobados | Fallidos | Errores | Omitidos | Duración |",
        "|---:|---:|---:|---:|---:|---:|",
        (
            f"| {datos['total']} | {datos['aprobados']} | {datos['fallos']} | "
            f"{datos['errores']} | {datos['omitidos']} | {datos['tiempo']:.2f} s |"
        ),
    ]

    casos_fallidos: list[tuple[str, str]] = datos["casos_fallidos"]  # type: ignore[assignment]
    if casos_fallidos:
        lineas.extend(["", "#### Pruebas con fallo o error", ""])
        lineas.append("| Caso | Detalle |")
        lineas.append("|---|---|")
        for identificador, detalle in casos_fallidos[:20]:
            detalle_limpio = detalle.replace("|", "\\|")
            lineas.append(f"| `{identificador}` | {detalle_limpio} |")
        if len(casos_fallidos) > 20:
            lineas.append(f"| ... | y {len(casos_fallidos) - 20} caso(s) adicional(es) |")

    return lineas


def _renderizar_cobertura_py(ruta: Path) -> list[str]:
    if not ruta.is_file():
        return [f"> ⚠️ No se encontró el reporte de cobertura Python en `{ruta}`."]

    datos = json.loads(ruta.read_text(encoding="utf-8"))
    totales = datos.get("totals", {})
    porcentaje = float(totales.get("percent_covered", 0.0))
    sentencias = int(totales.get("num_statements", 0))
    cubiertas = int(totales.get("covered_lines", 0))
    ramas_total = int(totales.get("num_branches", 0))
    ramas_cubiertas = int(totales.get("covered_branches", 0))
    porcentaje_ramas = (ramas_cubiertas / ramas_total * 100.0) if ramas_total else 100.0

    lineas = [
        "### Cobertura Backend (`pytest-cov`)",
        "",
        "| Métrica | Cubierto | Total | Porcentaje |",
        "|---|---:|---:|---:|",
        f"| Líneas / sentencias | {cubiertas} | {sentencias} | **{porcentaje:.2f} %** |",
        f"| Ramas (branches) | {ramas_cubiertas} | {ramas_total} | {porcentaje_ramas:.2f} % |",
    ]

    por_capa: dict[str, dict[str, int]] = {}
    for archivo, info in datos.get("files", {}).items():
        partes = Path(archivo).parts
        capa = partes[1] if len(partes) > 1 and partes[0] == "app" else partes[0]
        acum = por_capa.setdefault(capa, {"cubiertas": 0, "total": 0})
        resumen = info.get("summary", {})
        acum["cubiertas"] += int(resumen.get("covered_lines", 0))
        acum["total"] += int(resumen.get("num_statements", 0))

    if por_capa:
        lineas.extend(["", "| Capa (`app/`) | Líneas cubiertas | Sentencias | Cobertura |", "|---|---:|---:|---:|"])
        for capa, acum in sorted(por_capa.items()):
            pct = (acum["cubiertas"] / acum["total"] * 100.0) if acum["total"] else 100.0
            lineas.append(f"| `{capa}` | {acum['cubiertas']} | {acum['total']} | {pct:.2f} % |")

    return lineas


def _renderizar_cobertura_js(ruta: Path) -> list[str]:
    if not ruta.is_file():
        return [f"> ⚠️ No se encontró el reporte de cobertura Frontend en `{ruta}`."]

    datos = json.loads(ruta.read_text(encoding="utf-8"))
    total = datos.get("total", {})
    etiquetas = [
        ("statements", "Sentencias (Statements)"),
        ("branches", "Ramas (Branches)"),
        ("functions", "Funciones (Functions)"),
        ("lines", "Líneas (Lines)"),
    ]

    lineas = [
        "### Cobertura Frontend (`Vitest v8`)",
        "",
        "| Métrica | Cubierto | Total | Porcentaje |",
        "|---|---:|---:|---:|",
    ]
    for clave, nombre in etiquetas:
        metrica = total.get(clave, {})
        cubierto = metrica.get("covered", 0)
        tot = metrica.get("total", 0)
        pct = float(metrica.get("pct", 0.0))
        lineas.append(f"| {nombre} | {cubierto} | {tot} | **{pct:.2f} %** |")

    return lineas


def main() -> int:
    parser = argparse.ArgumentParser(description="Genera resumen Markdown para GitHub Actions.")
    parser.add_argument("--titulo", required=True, help="Título de la sección en el Summary.")
    parser.add_argument("--junit", type=Path, help="Ruta al archivo JUnit XML.")
    parser.add_argument("--coverage-py", type=Path, help="Ruta a coverage.json de pytest-cov.")
    parser.add_argument("--coverage-js", type=Path, help="Ruta a coverage-summary.json de Vitest.")
    args = parser.parse_args()

    salida: list[str] = [f"## {args.titulo}", ""]
    if args.junit:
        salida.extend(_renderizar_junit(args.junit))
        salida.append("")
    if args.coverage_py:
        salida.extend(_renderizar_cobertura_py(args.coverage_py))
        salida.append("")
    if args.coverage_js:
        salida.extend(_renderizar_cobertura_js(args.coverage_js))
        salida.append("")

    print("\n".join(salida))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
