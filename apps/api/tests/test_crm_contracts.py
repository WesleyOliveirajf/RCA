from rca_api.core.security import (
    pode_acessar_cliente,
    pode_excluir_card,
    pode_mover_card,
    pode_mover_para_etapa,
    pode_ver_card,
    precisa_liberacao_para_mover,
)
from rca_api.integrations.n8n import WEBHOOKS
from rca_api.schemas.contato import ContatoResponse
from rca_api.schemas.dashboard import EtapaResumo
from rca_api.schemas.qualificacao import AvaliacaoLead


def test_authorization_respects_open_funnel_and_ownership():
    assert pode_ver_card("vendedor", "owner", "viewer", "inativos") is True
    assert pode_ver_card("vendedor", "owner", "viewer", "negociacao") is False
    assert pode_ver_card("supervisor", "owner", "viewer", "negociacao") is True
    assert pode_excluir_card("vendedor", "owner", "owner", "negociacao") is False
    assert pode_excluir_card("supervisor", "owner", "viewer", "negociacao") is True
    assert pode_acessar_cliente(
        "vendedor",
        "viewer",
        [{"responsavel_id": "owner", "etapa": "negociacao"}],
    ) is False
    assert pode_mover_para_etapa("vendedor", "owner", "viewer", "negociacao") is False


def test_release_gate_blocks_only_qualified_to_negotiation():
    assert precisa_liberacao_para_mover("lead_qualificado", "negociacao", False) is True
    assert precisa_liberacao_para_mover("lead_qualificado", "negociacao", True) is False
    assert precisa_liberacao_para_mover("lead_qualificado", "primeiro_contato", False) is False
    assert pode_mover_card(
        "vendedor",
        "owner",
        "owner",
        "lead_qualificado",
        "negociacao",
        False,
    ) is False
    assert pode_mover_card(
        "vendedor",
        "owner",
        "owner",
        "lead_qualificado",
        "negociacao",
        True,
    ) is True


def test_n8n_webhook_map_includes_nutrition_sequence():
    assert WEBHOOKS["sequencia_email_educacional"] == "/webhook/sequencia-email-educacional"


def test_contracts_expose_dashboard_and_contact_fields():
    assert "score_medio" in EtapaResumo.model_fields
    assert "valor_historico_total" in EtapaResumo.model_fields
    assert "proximo_contato" in ContatoResponse.model_fields


def test_qualification_requires_explicit_approval():
    assert AvaliacaoLead().aprovado is False
