import { Router } from 'express';
import * as ctrl from '../controllers/impressoras.controller';
import { autenticar, autorizar } from '../middlewares/auth.middleware';

const router = Router();

router.use(autenticar);

// Consulta da impressora padrão (todos os perfis autenticados — integração com PDV/Caixa)
router.get('/padrao', ctrl.obterPadrao);

// Impressão de cupom não fiscal de venda e comprovante de movimento/fechamento de caixa (todos os perfis autenticados)
router.post('/imprimir/venda/:vendaId', ctrl.imprimirVenda);
router.post('/imprimir/movimento-caixa/:movimentoId', ctrl.imprimirMovimentoCaixa);
router.post('/imprimir/fechamento-caixa/:caixaId', ctrl.imprimirFechamentoCaixa);

// Catálogo, descoberta, listagem e logs (ADMINISTRADOR e GERENTE)
router.get('/catalogo', autorizar('ADMINISTRADOR', 'GERENTE'), ctrl.buscarCatalogo);
router.get('/sistema/disponiveis', autorizar('ADMINISTRADOR', 'GERENTE'), ctrl.descobrir);
router.get('/logs', autorizar('ADMINISTRADOR', 'GERENTE'), ctrl.listarLogs);
router.get('/', autorizar('ADMINISTRADOR', 'GERENTE'), ctrl.listar);
router.get('/:id', autorizar('ADMINISTRADOR', 'GERENTE'), ctrl.buscarPorId);

// Cadastro, edição e testes reais (ADMINISTRADOR e GERENTE)
router.post('/', autorizar('ADMINISTRADOR', 'GERENTE'), ctrl.criar);
router.put('/:id', autorizar('ADMINISTRADOR', 'GERENTE'), ctrl.atualizar);
router.patch('/:id/padrao', autorizar('ADMINISTRADOR', 'GERENTE'), ctrl.definirPadrao);
router.delete('/:id', autorizar('ADMINISTRADOR', 'GERENTE'), ctrl.remover);
router.post('/:id/testar-comunicacao', autorizar('ADMINISTRADOR', 'GERENTE'), ctrl.testarComunicacao);
router.post('/:id/cupom-teste', autorizar('ADMINISTRADOR', 'GERENTE'), ctrl.cupomTeste);

// Homologação física manual — somente ADMINISTRADOR após validação em equipamento real
router.patch('/:id/homologacao', autorizar('ADMINISTRADOR'), ctrl.marcarHomologacao);

export default router;
