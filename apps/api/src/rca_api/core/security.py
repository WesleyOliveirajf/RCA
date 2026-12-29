from typing import Literal

Perfil = Literal["vendedor", "supervisor", "admin", "superadmin"]

ETAPAS_FUNIL_ABERTO = frozenset({"inativos", "primeiro_contato", "em_analise", "lead_qualificado"})

HIERARQUIA: dict[Perfil, int] = {
    "vendedor": 1,
    "supervisor": 2,
    "admin": 3,
    "superadmin": 4,
}


def perfil_tem_acesso(perfil_usuario: Perfil, perfil_minimo: Perfil) -> bool:
    return HIERARQUIA.get(perfil_usuario, 0) >= HIERARQUIA.get(perfil_minimo, 99)


def _eh_gestor(perfil: Perfil) -> bool:
    return perfil in ("supervisor", "admin", "superadmin")


def pode_ver_card(
    perfil: Perfil,
    responsavel_id: str | None,
    user_id: str,
    etapa: str | None = None,
) -> bool:
    return _eh_gestor(perfil) or responsavel_id == user_id or etapa in ETAPAS_FUNIL_ABERTO


def pode_excluir_card(
    perfil: Perfil,
    responsavel_id: str | None,
    user_id: str,
    etapa: str | None = None,
) -> bool:
    return _eh_gestor(perfil)


def pode_acessar_cliente(
    perfil: Perfil,
    user_id: str,
    cards: list[dict],
) -> bool:
    return _eh_gestor(perfil) or any(
        card.get("responsavel_id") == user_id or card.get("etapa") in ETAPAS_FUNIL_ABERTO
        for card in cards
    )


def pode_mover_para_etapa(
    perfil: Perfil,
    responsavel_id: str | None,
    user_id: str,
    etapa_destino: str,
) -> bool:
    return _eh_gestor(perfil) or responsavel_id == user_id or etapa_destino in ETAPAS_FUNIL_ABERTO


def pode_interagir_com_card(
    perfil: Perfil,
    responsavel_id: str | None,
    user_id: str,
    etapa_atual: str | None,
) -> bool:
    return _eh_gestor(perfil) or responsavel_id == user_id or etapa_atual in ETAPAS_FUNIL_ABERTO


def precisa_liberacao_para_mover(
    etapa_atual: str | None,
    etapa_destino: str,
    liberado: bool | None,
) -> bool:
    return etapa_atual == "lead_qualificado" and etapa_destino == "negociacao" and not liberado


def pode_mover_card(
    perfil: Perfil,
    responsavel_id: str | None,
    user_id: str,
    etapa_atual: str | None,
    etapa_destino: str,
    liberado: bool | None = None,
) -> bool:
    return (
        pode_interagir_com_card(perfil, responsavel_id, user_id, etapa_atual)
        and pode_mover_para_etapa(perfil, responsavel_id, user_id, etapa_destino)
        and not precisa_liberacao_para_mover(etapa_atual, etapa_destino, liberado)
    )
