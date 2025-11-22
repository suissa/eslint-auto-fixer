#!/usr/bin/env node
import { execSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

const eslintBinPath = require.resolve('eslint/bin/eslint.js');

interface EslintError {
  line: number;
  column: number;
  message: string;
  ruleId: string;
  filePath: string;
}

interface FixStrategy {
  ruleName: string;
  fix: (content: string, errors: EslintError[]) => string;
  description: string;
}

// Estratégias de correção mais inteligentes
const fixStrategies: FixStrategy[] = [
  {
    ruleName: '@typescript-eslint/naming-convention',
    description: 'Converter variáveis UPPER_CASE para camelCase',
    fix: (content: string, errors: EslintError[]): string => {
      const lines = content.split('\n');
      const replacements = new Map<string, string>();

      // Primeiro, identificar todas as variáveis que precisam ser renomeadas
      for (const error of errors) {
        const lineIndex = error.line - 1;
        const line = lines[lineIndex];

        const match = line.match(/(const|let|var)\s+([A-Z_]+)(\s*[:=])/);
        if (match) {
          const varName = match[2];
          const camelCase = varName
            .toLowerCase()
            .replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
          replacements.set(varName, camelCase);
        }
      }

      // Aplicar todas as substituições
      let newContent = content;
      for (const [oldName, newName] of replacements) {
        // Substituir apenas palavras completas (word boundaries)
        const regex = new RegExp(`\\b${oldName}\\b`, 'g');
        newContent = newContent.replace(regex, newName);
      }

      return newContent;
    },
  },
  {
    ruleName: '@typescript-eslint/prefer-nullish-coalescing',
    description: 'Substituir || por ?? (operador de coalescência nula)',
    fix: (content: string, errors: EslintError[]): string => {
      const lines = content.split('\n');

      for (const error of errors) {
        const lineIndex = error.line - 1;
        const line = lines[lineIndex];

        // Substituir apenas || que não estão em strings ou comentários
        if (!line.trim().startsWith('//') && !line.includes("'||'") && !line.includes('"||"')) {
          // Trocar || por ?? apenas uma vez por linha (na posição do erro)
          const beforeColumn = line.substring(0, error.column - 1);
          const afterColumn = line.substring(error.column - 1);

          // Encontrar o próximo ||
          const orIndex = afterColumn.indexOf('||');
          if (orIndex !== -1) {
            const before = afterColumn.substring(0, orIndex);
            const after = afterColumn.substring(orIndex + 2);
            lines[lineIndex] = beforeColumn + before + '??' + after;
          }
        }
      }

      return lines.join('\n');
    },
  },
  {
    ruleName: 'eqeqeq',
    description: 'Substituir != por !==',
    fix: (content: string, errors: EslintError[]): string => {
      const lines = content.split('\n');

      for (const error of errors) {
        const lineIndex = error.line - 1;
        const line = lines[lineIndex];

        // Substituir != por !== (evitando !==)
        lines[lineIndex] = line.replace(/\s!=\s/g, ' !== ');
      }

      return lines.join('\n');
    },
  },
  {
    ruleName: '@typescript-eslint/no-floating-promises',
    description: 'Adicionar void em Promises não aguardadas',
    fix: (content: string, errors: EslintError[]): string => {
      const lines = content.split('\n');

      for (const error of errors) {
        const lineIndex = error.line - 1;
        const line = lines[lineIndex];
        const trimmed = line.trim();

        // Não adicionar void se já tem await ou void
        if (trimmed.startsWith('await ') || trimmed.startsWith('void ')) {
          continue;
        }

        // Detectar indentação
        const indent = line.match(/^(\s*)/)?.[1] || '';
        const code = line.trim();

        // Adicionar void mantendo a indentação
        lines[lineIndex] = indent + 'void ' + code;
      }

      return lines.join('\n');
    },
  },
  {
    ruleName: '@typescript-eslint/explicit-function-return-type',
    description: 'Adicionar tipo de retorno em funções',
    fix: (content: string, errors: EslintError[]): string => {
      const lines = content.split('\n');

      for (const error of errors) {
        const lineIndex = error.line - 1;
        let line = lines[lineIndex];

        // Detectar se é async
        const isAsync = line.includes('async');

        // Função normal: function nome()
        if (line.match(/function\s+\w+\s*\([^)]*\)\s*{/)) {
          const returnType = isAsync ? ': Promise<void>' : ': void';
          line = line.replace(/(\([^)]*\))\s*{/, `$1${returnType} {`);
        }
        // Arrow function: const nome = () =>
        else if (line.match(/=\s*(async\s+)?\([^)]*\)\s*=>\s*{/)) {
          const returnType = isAsync ? ': Promise<void>' : ': void';
          line = line.replace(/(\([^)]*\))\s*=>/, `$1${returnType} =>`);
        }

        lines[lineIndex] = line;
      }

      return lines.join('\n');
    },
  },
  {
    ruleName: '@typescript-eslint/no-explicit-any',
    description: 'Substituir any por unknown',
    fix: (content: string, errors: EslintError[]): string => {
      const lines = content.split('\n');

      for (const error of errors) {
        const lineIndex = error.line - 1;
        const line = lines[lineIndex];

        // Substituir : any por : unknown (parâmetros e variáveis)
        lines[lineIndex] = line.replace(/:\s*any\b/g, ': unknown');
      }

      return lines.join('\n');
    },
  },
  {
    ruleName: '@typescript-eslint/restrict-template-expressions',
    description: 'Converter unknown para string em template literals',
    fix: (content: string, errors: EslintError[]): string => {
      const lines = content.split('\n');

      for (const error of errors) {
        const lineIndex = error.line - 1;
        const line = lines[lineIndex];

        // Procurar ${variável} e converter para ${String(variável)}
        const templateMatch = line.match(/\$\{([^}]+)\}/g);
        if (templateMatch) {
          let newLine = line;
          for (const match of templateMatch) {
            const varName = match.slice(2, -1).trim();
            // Se não começar com String(, adicionar
            if (!varName.startsWith('String(')) {
              newLine = newLine.replace(match, `\${String(${varName})}`);
            }
          }
          lines[lineIndex] = newLine;
        }
      }

      return lines.join('\n');
    },
  },
  {
    ruleName: 'no-constant-binary-expression',
    description: 'Remover comparações constantes',
    fix: (content: string, errors: EslintError[]): string => {
      const lines = content.split('\n');

      for (const error of errors) {
        const lineIndex = error.line - 1;
        const line = lines[lineIndex];

        // Detectar padrão: if (!x != null && !x !== '')
        // Simplificar para: if (x !== null && x !== '')
        if (line.includes('!') && line.includes('!==')) {
          // Remover negações duplas
          lines[lineIndex] = line
            .replace(/!\s*(\w+)\s*!==\s*null/g, '$1 !== null')
            .replace(/!\s*(\w+)\s*!==\s*''/g, "$1 !== ''");
        }
      }

      return lines.join('\n');
    },
  },
];

function parseEslintOutput(output: string): EslintError[] {
  const errors: EslintError[] = [];
  const lines = output.split('\n');
  let currentFile = '';

  for (const line of lines) {
    if (line.startsWith('/') || line.match(/^[A-Z]:\\/)) {
      currentFile = line.trim();
      continue;
    }

    const errorMatch = line.match(/^\s+(\d+):(\d+)\s+error\s+(.+?)\s{2,}([@\w-/]+)$/);
    if (errorMatch) {
      errors.push({
        line: parseInt(errorMatch[1]),
        column: parseInt(errorMatch[2]),
        message: errorMatch[3].trim(),
        ruleId: errorMatch[4],
        filePath: currentFile,
      });
    }
  }

  return errors;
}

function applyFixes(filePath: string, errors: EslintError[]): number {
  if (!fs.existsSync(filePath)) {
    console.log(`❌ Arquivo não encontrado: ${filePath}`);
    return 0;
  }

  let content = fs.readFileSync(filePath, 'utf-8');
  const originalContent = content;
  let totalFixes = 0;

  // Agrupar erros por regra
  const errorsByRule = new Map<string, EslintError[]>();
  for (const error of errors) {
    if (!errorsByRule.has(error.ruleId)) {
      errorsByRule.set(error.ruleId, []);
    }
    errorsByRule.get(error.ruleId)?.push(error);
  }

  // Aplicar correções por estratégia (ordem importa!)
  const ruleOrder = [
    'eqeqeq',
    '@typescript-eslint/naming-convention',
    '@typescript-eslint/prefer-nullish-coalescing',
    '@typescript-eslint/no-explicit-any',
    '@typescript-eslint/explicit-function-return-type',
    '@typescript-eslint/restrict-template-expressions',
    'no-constant-binary-expression',
    '@typescript-eslint/no-floating-promises',
  ];

  for (const ruleName of ruleOrder) {
    const strategy = fixStrategies.find(s => s.ruleName === ruleName);
    const ruleErrors = errorsByRule.get(ruleName);

    if (strategy && ruleErrors && ruleErrors.length > 0) {
      console.log(`\n🔧 ${strategy.description}`);
      console.log(`   Regra: ${strategy.ruleName}`);
      console.log(`   Erros: ${ruleErrors.length}`);

      try {
        const newContent = strategy.fix(content, ruleErrors);
        if (newContent !== content) {
          content = newContent;
          totalFixes += ruleErrors.length;
          console.log('   ✅ Aplicado com sucesso');
        }
      } catch (err) {
        console.log(`   ❌ Erro ao aplicar: ${err}`);
      }
    }
  }

  if (content !== originalContent) {
    fs.writeFileSync(filePath, content, 'utf-8');
    console.log('\n💾 Arquivo atualizado');
  }

  return totalFixes;
}

function runEslint(args = '. --ext .ts'): string {
  try {
    execSync(`node "${eslintBinPath}" ${args}`, { encoding: 'utf-8' });
    return '';
  } catch (error: unknown) {
    if (error && typeof error === 'object' && 'stdout' in error) {
      return String((error as { stdout: unknown }).stdout);
    }
    return '';
  }
}

function main(): void {
  console.log('🚀 ESLint Auto-Fixer v2\n');

  // Obter arquivo do argumento de linha de comando
  const targetFile = process.argv[2];

  if (!targetFile) {
    console.log('❌ Erro: Nenhum arquivo especificado');
    console.log('\n📖 Uso:');
    console.log('   npx eslint-auto-fixex <arquivo.ts>');
    console.log('   npx eslint-auto-fixex src/index.ts');
    console.log('\nOu para escanear todos os arquivos .ts:');
    console.log('   npx eslint-auto-fixex .');
    process.exit(1);
  }

  // Verificar se o arquivo existe
  if (targetFile !== '.' && !fs.existsSync(targetFile)) {
    console.log(`❌ Erro: Arquivo não encontrado: ${targetFile}`);
    process.exit(1);
  }

  const eslintArgs = targetFile === '.' ? '. --ext .ts' : targetFile;

  console.log(`📂 Alvo: ${targetFile}`);
  console.log('📊 Executando ESLint inicial...');
  const initialOutput = runEslint(eslintArgs);

  if (!initialOutput) {
    console.log('✨ Nenhum erro encontrado!');
    return;
  }

  const errors = parseEslintOutput(initialOutput);

  if (errors.length === 0) {
    console.log('⚠️  Não foi possível parsear os erros');
    return;
  }

  console.log(`\n🔍 Total: ${errors.length} erros`);

  const errorsByFile = new Map<string, EslintError[]>();
  for (const error of errors) {
    if (!errorsByFile.has(error.filePath)) {
      errorsByFile.set(error.filePath, []);
    }
    errorsByFile.get(error.filePath)?.push(error);
  }

  console.log(`📁 Arquivos: ${errorsByFile.size}`);

  // Mostrar distribuição por tipo de erro
  const errorsByType = new Map<string, number>();
  for (const error of errors) {
    errorsByType.set(error.ruleId, (errorsByType.get(error.ruleId) || 0) + 1);
  }

  console.log('\n📋 Distribuição de erros:');
  for (const [rule, count] of Array.from(errorsByType.entries()).sort((a, b) => b[1] - a[1])) {
    console.log(`   ${count}x ${rule}`);
  }

  // Aplicar correções
  let totalFixes = 0;
  for (const [filePath, fileErrors] of errorsByFile) {
    console.log(`\n${'='.repeat(70)}`);
    console.log(`📄 ${path.basename(filePath)}`);
    console.log(`   ${filePath}`);
    console.log(`   ${fileErrors.length} erros`);

    const fixes = applyFixes(filePath, fileErrors);
    totalFixes += fixes;
  }

  console.log(`\n${'='.repeat(70)}`);
  console.log(`\n✨ Correções aplicadas: ${totalFixes}`);

  if (totalFixes > 0) {
    console.log('\n🔄 Executando ESLint novamente...\n');
    const finalOutput = runEslint();
    const remainingErrors = parseEslintOutput(finalOutput);

    const fixed = errors.length - remainingErrors.length;
    const percentage = ((fixed / errors.length) * 100).toFixed(1);

    console.log('\n📊 Resultado:');
    console.log(`   Inicial: ${errors.length} erros`);
    console.log(`   Corrigidos: ${fixed} erros (${percentage}%)`);
    console.log(`   Restantes: ${remainingErrors.length} erros`);

    if (remainingErrors.length === 0) {
      console.log('\n🎉 Todos os erros foram corrigidos!');
    } else {
      console.log('\n⚠️  Erros restantes precisam de atenção manual');

      // Mostrar quais tipos de erro ainda existem
      const remainingByType = new Map<string, number>();
      for (const error of remainingErrors) {
        remainingByType.set(error.ruleId, (remainingByType.get(error.ruleId) || 0) + 1);
      }

      console.log('\n📋 Erros que ainda precisam ser corrigidos:');
      for (const [rule, count] of Array.from(remainingByType.entries()).sort((a, b) => b[1] - a[1])) {
        console.log(`   ${count}x ${rule}`);
      }
    }
  }
}

main();
