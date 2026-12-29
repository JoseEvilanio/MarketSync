import { CodePage } from './types';

/**
 * Tabelas de codificação de caracteres para impressoras térmicas ESC/POS.
 * Garante impressão correta de acentuação da língua portuguesa (á, é, í, ó, ú, ã, õ, ç, etc.)
 * sem depender de módulos nativos (iconv) ou alterações no ambiente do Windows.
 */

export const CODE_PAGE_ESC_T: Record<CodePage, number> = {
  PC850: 2, // ESC t 2 → Multilingual Latin I (mais suportada em Epson/Elgin/Bematech/Daruma/Tanca/Sweda)
  PC860: 3, // ESC t 3 → Portuguese
  WINDOWS_1252: 16, // ESC t 16 → WPC1252 (alguns modelos Epson/Elgin)
};

// Mapeamento dos caracteres estendidos mais comuns em PT-BR e símbolos comerciais para CP850
const MAPA_PC850: Record<string, number> = {
  'Ç': 0x80, 'ü': 0x81, 'é': 0x82, 'â': 0x83, 'ä': 0x84, 'à': 0x85, 'å': 0x86, 'ç': 0x87,
  'ê': 0x88, 'ë': 0x89, 'è': 0x8a, 'ï': 0x8b, 'î': 0x8c, 'ì': 0x8d, 'Ä': 0x8e, 'Å': 0x8f,
  'É': 0x90, 'æ': 0x91, 'Æ': 0x92, 'ô': 0x93, 'ö': 0x94, 'ò': 0x95, 'û': 0x96, 'ù': 0x97,
  'ÿ': 0x98, 'Ö': 0x99, 'Ü': 0x9a, 'ø': 0x9b, '£': 0x9c, 'Ø': 0x9d, '×': 0x9e, 'ƒ': 0x9f,
  'á': 0xa0, 'í': 0xa1, 'ó': 0xa2, 'ú': 0xa3, 'ñ': 0xa4, 'Ñ': 0xa5, 'ª': 0xa6, 'º': 0xa7,
  '¿': 0xa8, '®': 0xa9, '¬': 0xaa, '½': 0xab, '¼': 0xac, '¡': 0xad, '«': 0xae, '»': 0xaf,
  'Á': 0xb5, 'Â': 0xb6, 'À': 0xb7, '©': 0xb8, '¢': 0xbd, '¥': 0xbe,
  'ã': 0xc6, 'Ã': 0xc7, '¤': 0xcf, 'ð': 0xd0, 'Ð': 0xd1, 'Ê': 0xd2, 'Ë': 0xd3, 'È': 0xd4,
  'Í': 0xd6, 'Î': 0xd7, 'Ï': 0xd8, 'Ó': 0xe0, 'ß': 0xe1, 'Ô': 0xe2, 'Ò': 0xe3,
  'õ': 0xe4, 'Õ': 0xe5, 'µ': 0xe6, 'þ': 0xe7, 'Þ': 0xe8, 'Ú': 0xe9, 'Û': 0xea, 'Ù': 0xeb,
  'ý': 0xec, 'Ý': 0xed, '¯': 0xee, '´': 0xef, '±': 0xf1, '÷': 0xf6, '°': 0xf8, '¨': 0xf9,
  '·': 0xfa, '¹': 0xfb, '³': 0xfc, '²': 0xfd, '€': 0x45,
};

// Diferenças e caracteres estendidos em PC860 (Português)
const MAPA_PC860: Record<string, number> = {
  'Ç': 0x80, 'ü': 0x81, 'é': 0x82, 'â': 0x83, 'ã': 0x84, 'à': 0x85, 'Á': 0x86, 'ç': 0x87,
  'ê': 0x88, 'Ê': 0x89, 'è': 0x8a, 'Í': 0x8b, 'Ô': 0x8c, 'ì': 0x8d, 'Ã': 0x8e, 'Â': 0x8f,
  'É': 0x90, 'À': 0x91, 'È': 0x92, 'ô': 0x93, 'õ': 0x94, 'ò': 0x95, 'Ú': 0x96, 'ù': 0x97,
  'Ì': 0x98, 'Õ': 0x99, 'Ü': 0x9a, '¢': 0x9b, '£': 0x9c, 'Ù': 0x9d, 'Ó': 0x9f,
  'á': 0xa0, 'í': 0xa1, 'ó': 0xa2, 'ú': 0xa3, 'ñ': 0xa4, 'Ñ': 0xa5, 'ª': 0xa6, 'º': 0xa7,
  '¿': 0xa8, 'Ò': 0xa9, '¬': 0xaa, '½': 0xab, '¼': 0xac, '¡': 0xad, '«': 0xae, '»': 0xaf,
  'µ': 0xe6, '±': 0xf1, '÷': 0xf6, '°': 0xf8, '·': 0xfa, '²': 0xfd,
};

function removerAcentoFallback(ch: string): string {
  const normalizado = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (normalizado.length === 1 && normalizado.charCodeAt(0) < 0x80) return normalizado;
  const substituicoes: Record<string, string> = {
    '—': '-', '–': '-', '•': '*', '…': '...', '“': '"', '”': '"', '‘': "'", '’': "'",
    '\u00A0': ' ', '§': 'S',
  };
  return substituicoes[ch] ?? '?';
}

export function codificarTextoImpressora(texto: string, codePage: CodePage = 'PC850'): Buffer {
  const bytes: number[] = [];

  for (const ch of texto) {
    const code = ch.charCodeAt(0);

    // ASCII imprimível, LF, CR e TAB
    if (code >= 0x20 && code <= 0x7e) {
      bytes.push(code);
      continue;
    }
    if (code === 0x0a || code === 0x0d || code === 0x09) {
      bytes.push(code);
      continue;
    }

    if (codePage === 'WINDOWS_1252') {
      if (code >= 0xa0 && code <= 0xff) {
        bytes.push(code);
        continue;
      }
      if (ch === '€') {
        bytes.push(0x80);
        continue;
      }
    } else {
      const mapa = codePage === 'PC860' ? MAPA_PC860 : MAPA_PC850;
      const mapped = mapa[ch];
      if (mapped !== undefined) {
        bytes.push(mapped);
        continue;
      }
    }

    // Fallback ASCII seguro para caracteres sem representação na codepage
    const fb = removerAcentoFallback(ch);
    for (let i = 0; i < fb.length; i++) {
      bytes.push(fb.charCodeAt(i) & 0x7f);
    }
  }

  return Buffer.from(bytes);
}
