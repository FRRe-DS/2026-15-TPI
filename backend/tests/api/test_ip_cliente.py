from types import SimpleNamespace

from app.api.ip_cliente import obtener_ip_cliente
from starlette.datastructures import Headers


def _request(peer: str, *cabeceras: tuple[str, str]) -> SimpleNamespace:
    return SimpleNamespace(
        client=SimpleNamespace(host=peer),
        headers=Headers(raw=[(nombre.encode(), valor.encode()) for nombre, valor in cabeceras]),
    )


def test_sin_proxy_configurado_ignora_x_forwarded_for() -> None:
    request = _request(
        "10.0.0.8",
        ("x-forwarded-for", "203.0.113.50, 198.51.100.10"),
    )

    assert obtener_ip_cliente(request, SimpleNamespace(TRUST_X_FORWARDED_FOR=False)) == "10.0.0.8"


def test_con_proxy_configurado_toma_solo_el_ultimo_valor_de_la_plataforma() -> None:
    request = _request(
        "10.0.0.8",
        ("x-forwarded-for", "203.0.113.50, 198.51.100.10"),
    )

    assert (
        obtener_ip_cliente(request, SimpleNamespace(TRUST_X_FORWARDED_FOR=True)) == "198.51.100.10"
    )


def test_con_proxy_configurado_combina_cabeceras_y_usa_la_ultima() -> None:
    request = _request(
        "10.0.0.8",
        ("x-forwarded-for", "203.0.113.50"),
        ("x-forwarded-for", "198.51.100.10"),
    )

    assert (
        obtener_ip_cliente(request, SimpleNamespace(TRUST_X_FORWARDED_FOR=True)) == "198.51.100.10"
    )


def test_un_ultimo_valor_invalido_cae_a_la_ip_del_par() -> None:
    request = _request(
        "10.0.0.8",
        ("x-forwarded-for", "203.0.113.50, no-es-una-ip"),
    )

    assert obtener_ip_cliente(request, SimpleNamespace(TRUST_X_FORWARDED_FOR=True)) == "10.0.0.8"


def test_acepta_ipv6_y_puerto_en_el_ultimo_valor() -> None:
    request = _request(
        "10.0.0.8",
        ("x-forwarded-for", "203.0.113.50, [2001:db8::1]:443"),
    )

    assert obtener_ip_cliente(request, SimpleNamespace(TRUST_X_FORWARDED_FOR=True)) == "2001:db8::1"
