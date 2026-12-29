-- CreateEnum
CREATE TYPE "TipoConexaoImpressora" AS ENUM ('USB', 'ETHERNET', 'SERIAL');

-- CreateEnum
CREATE TYPE "ProtocoloImpressora" AS ENUM ('ESC_POS', 'GENERICO');

-- CreateEnum
CREATE TYPE "CodePageImpressora" AS ENUM ('PC850', 'PC860', 'WINDOWS_1252');

-- CreateEnum
CREATE TYPE "NivelHomologacaoImpressora" AS ENUM ('COMPATIVEL_PROTOCOLO', 'TESTADO_SISTEMA', 'HOMOLOGADO_FISICO');

-- CreateEnum
CREATE TYPE "StatusConexaoImpressora" AS ENUM ('NAO_TESTADA', 'CONECTADA', 'DESCONECTADA', 'COMUNICACAO_OK', 'FALHA_COMUNICACAO');

-- CreateEnum
CREATE TYPE "TipoOperacaoImpressora" AS ENUM ('TESTE_COMUNICACAO', 'CUPOM_TESTE', 'DESCOBERTA', 'CADASTRO', 'EDICAO', 'STATUS');

-- CreateTable
CREATE TABLE "impressoras" (
    "id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "fabricante" TEXT NOT NULL,
    "modelo" TEXT NOT NULL,
    "tipoConexao" "TipoConexaoImpressora" NOT NULL,
    "protocolo" "ProtocoloImpressora" NOT NULL DEFAULT 'ESC_POS',
    "larguraPapel" INTEGER NOT NULL DEFAULT 80,
    "enderecoIp" TEXT,
    "porta" INTEGER,
    "nomeDispositivo" TEXT,
    "estacao" TEXT,
    "codePage" "CodePageImpressora" NOT NULL DEFAULT 'PC850',
    "suportaCorte" BOOLEAN NOT NULL DEFAULT true,
    "suportaQrCode" BOOLEAN NOT NULL DEFAULT true,
    "suportaStatus" BOOLEAN NOT NULL DEFAULT false,
    "baudRate" INTEGER,
    "padrao" BOOLEAN NOT NULL DEFAULT false,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "nivelHomologacao" "NivelHomologacaoImpressora" NOT NULL DEFAULT 'COMPATIVEL_PROTOCOLO',
    "statusConexao" "StatusConexaoImpressora" NOT NULL DEFAULT 'NAO_TESTADA',
    "ultimoTesteEm" TIMESTAMP(3),
    "ultimoResultado" TEXT,
    "ultimoErro" TEXT,
    "observacoes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "impressoras_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "logs_impressora" (
    "id" TEXT NOT NULL,
    "impressoraId" TEXT,
    "usuarioId" TEXT,
    "operacao" "TipoOperacaoImpressora" NOT NULL,
    "sucesso" BOOLEAN NOT NULL,
    "codigoResultado" TEXT NOT NULL,
    "mensagem" TEXT NOT NULL,
    "detalhes" JSONB,
    "duracaoMs" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "logs_impressora_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "impressoras_ativo_deletedAt_idx" ON "impressoras"("ativo", "deletedAt");

-- CreateIndex
CREATE INDEX "impressoras_estacao_padrao_idx" ON "impressoras"("estacao", "padrao");

-- CreateIndex
CREATE INDEX "logs_impressora_impressoraId_createdAt_idx" ON "logs_impressora"("impressoraId", "createdAt");

-- CreateIndex
CREATE INDEX "logs_impressora_createdAt_idx" ON "logs_impressora"("createdAt");

-- AddForeignKey
ALTER TABLE "logs_impressora" ADD CONSTRAINT "logs_impressora_impressoraId_fkey" FOREIGN KEY ("impressoraId") REFERENCES "impressoras"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "logs_impressora" ADD CONSTRAINT "logs_impressora_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

