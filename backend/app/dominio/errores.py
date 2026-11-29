class ErrorDeDominio(Exception):
    """Base de los errores del dominio."""


class NoEncontrado(ErrorDeDominio):
    pass


class DniDuplicado(ErrorDeDominio):
    pass


class PatenteDuplicada(ErrorDeDominio):
    pass


class TransicionInvalida(ErrorDeDominio):
    pass


class LicenciaVigenteRequerida(ErrorDeDominio):
    pass


class DatosInvalidos(ErrorDeDominio):
    pass


class ConductorNoHabilitado(ErrorDeDominio):
    pass


class SolicitudDuplicada(ErrorDeDominio):
    pass


class CalificacionDuplicada(ErrorDeDominio):
    pass


class AccesoProhibido(ErrorDeDominio):
    pass


class RolNoAutorizado(ErrorDeDominio):
    pass
