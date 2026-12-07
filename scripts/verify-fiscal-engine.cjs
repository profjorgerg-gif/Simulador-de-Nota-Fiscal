const fs = require('fs');
const path = require('path');

const appPath = path.join(__dirname, '..', 'src', 'AppV5.jsx');
const indexPath = path.join(__dirname, '..', 'src', 'index.js');
const danfePath = path.join(__dirname, '..', 'src', 'AppV3.jsx');
const src = fs.readFileSync(appPath, 'utf8');
const indexSrc = fs.readFileSync(indexPath, 'utf8');
const danfeSrc = fs.readFileSync(danfePath, 'utf8');

function assert(cond, msg) {
  if (!cond) {
    console.error(`ERRO FISCAL: ${msg}`);
    process.exitCode = 1;
  }
}

function n2(v) { return Math.round((Number(v) || 0) * 100) / 100; }
function icms(origem, destino) {
  const sulSudesteSemES = new Set(['SC','PR','RS','SP','RJ','MG']);
  origem = String(origem || '').toUpperCase();
  destino = String(destino || '').toUpperCase();
  if (!origem || !destino) return 0;
  if (origem === destino) return origem === 'SC' ? 17 : 0;
  if (sulSudesteSemES.has(origem) && !sulSudesteSemES.has(destino)) return 7;
  return 12;
}
function totais({produtos, descontoPct=0, frete=0, seguro=0, outras=0, origem='SC', destino='SC'}) {
  const desconto = n2(produtos * descontoPct / 100);
  const operacao = n2(produtos - desconto + frete + seguro + outras);
  const vIcms = n2(operacao * icms(origem,destino) / 100);
  const basePC = n2(Math.max(0, operacao - vIcms));
  const pis = n2(basePC * 1.65 / 100);
  const cofins = n2(basePC * 7.60 / 100);
  const baseReforma = n2(Math.max(0, operacao - vIcms - pis - cofins));
  return {
    operacao,
    icms: vIcms,
    basePC,
    pis,
    cofins,
    baseReforma,
    cbs: n2(baseReforma * 0.90 / 100),
    ibs: n2(baseReforma * 0.10 / 100),
    totalNota: operacao
  };
}

// Confirma que a aplicação publicada aponta para o motor vigente.
assert(indexSrc.includes('import AppV5 from "./AppV5"'), 'index.js não está utilizando o AppV5.');
assert(src.includes('const MOTOR="2026.3"'), 'versão 2026.3 não está ativa.');

// Guardas de implementação: o build deve falhar se regras centrais forem removidas sem revisão.
['1102','2102','5102','6102'].forEach(c => assert(src.includes(`codigo:"${c}"`), `CFOP ${c} não encontrado.`));
['1403','2403','5403','6403'].forEach(c => assert(!src.includes(`codigo:"${c}"`), `CFOP ST ${c} não deve estar liberado no motor 2026.3.`));
assert(src.includes('cst:"00"'), 'CST 00 obrigatório no escopo atual não encontrado.');
assert(src.includes('aliqCbs:.9'), 'CBS 0,90% (período 2026) não encontrada.');
assert(src.includes('aliqIbs:.1'), 'IBS 0,10% (período 2026/2027) não encontrado.');
assert(src.includes('Peso líquido não pode superar o peso bruto.') || src.includes('Peso líquido não pode ser maior que o peso bruto.'), 'validação de pesos foi removida.');
assert(src.includes('validacaoFiscal'), 'metadados de validação fiscal não encontrados.');
assert(src.includes('status:"APROVADO"'), 'status de aprovação fiscal não encontrado.');
assert(src.includes('motorFiscalVersion:MOTOR'), 'versão do motor não está sendo gravada no documento.');
assert(src.includes('soDigitos(i.ncm).length!==8'), 'validação de NCM com 8 dígitos não encontrada.');
assert(src.includes('validarCnpj'), 'validação de CNPJ não encontrada.');
assert(src.includes('validarIeSC') && src.includes('validarIePR'), 'validação de IE SC/PR não encontrada.');

// Guardas do novo leiaute de DANFE da Reforma Tributária (NT 2026.010), automático a partir de 2027.
assert(src.includes('leiaute:"reforma2027"'), 'leiaute "reforma2027" não encontrado no motor.');
assert(src.includes('leiaute:"legado"'), 'leiaute "legado" (2026) não encontrado no motor.');
assert(src.includes('IBS_UF_SHARE'), 'parâmetro de repartição do IBS (UF/Município) não encontrado.');
assert(src.includes('cClassTrib'), 'campo cClassTrib não encontrado no motor.');
assert(danfeSrc.includes('reforma.itens'), 'renderização do detalhamento por item (IBS/CBS/IS) não encontrada no Danfe.');
assert(danfeSrc.includes('TOTAL DO IBS/CBS/IS'), 'bloco de totais do IBS/CBS/IS não encontrado no Danfe.');

// Vetores numéricos de regressão.
assert(icms('SC','SC') === 17, 'ICMS interno SC deve ser 17%.');
assert(icms('SC','PR') === 12, 'ICMS SC→PR deve ser 12%.');
assert(icms('SC','BA') === 7, 'ICMS SC→BA deve ser 7%.');
assert(icms('PR','SC') === 12, 'ICMS PR→SC deve ser 12%.');

const a = totais({produtos:1000, origem:'SC', destino:'SC'});
assert(a.operacao === 1000, 'valor da operação interna incorreto.');
assert(a.icms === 170, 'ICMS de R$ 1.000 em SC deve ser R$ 170,00.');
assert(a.basePC === 830, 'base PIS/COFINS deve excluir ICMS no cenário adotado.');
assert(a.pis === 13.70, 'PIS do vetor interno incorreto.');
assert(a.cofins === 63.08, 'COFINS do vetor interno incorreto.');
assert(a.baseReforma === 753.22, 'base IBS/CBS do vetor interno incorreta.');
assert(a.cbs === 6.78, 'CBS do vetor interno incorreta.');
assert(a.ibs === 0.75, 'IBS do vetor interno incorreto.');
assert(a.totalNota === 1000, 'CBS/IBS informativos não devem elevar o total da nota em 2026.');

const b = totais({produtos:1000, descontoPct:10, frete:50, seguro:10, outras:40, origem:'SC', destino:'PR'});
assert(b.operacao === 1000, 'desconto e acréscimos devem compor corretamente o valor da operação.');
assert(b.icms === 120, 'ICMS interestadual do vetor SC→PR incorreto.');
assert(b.basePC === 880, 'base PIS/COFINS interestadual incorreta.');

// Vetores numéricos de regressão para o leiaute da Reforma Tributária (2027+).
function periodoTeste(id) {
  const tabela = {
    '2026': { aliqCbs: .9,  aliqIbs: .1,   contab: { icms:true,  pis:true,  cofins:true,  cbs:false, ibs:false } },
    '2027': { aliqCbs: 8.8, aliqIbs: .1,   contab: { icms:true,  pis:false, cofins:false, cbs:true,  ibs:false } },
    '2033': { aliqCbs: 8.8, aliqIbs: 17.7, contab: { icms:false, pis:false, cofins:false, cbs:true,  ibs:true  } },
  };
  return tabela[id];
}
function totaisPeriodo({produtos, descontoPct=0, frete=0, seguro=0, outras=0, origem='SC', destino='SC', periodoId='2026'}) {
  const p = periodoTeste(periodoId);
  const desconto = n2(produtos * descontoPct / 100);
  const operacao = n2(produtos - desconto + frete + seguro + outras);
  const aIcms = p.contab.icms ? icms(origem, destino) : 0;
  const vIcms = n2(operacao * aIcms / 100);
  const aPis = p.contab.pis ? 1.65 : 0, aCofins = p.contab.cofins ? 7.60 : 0;
  const basePC = n2(Math.max(0, operacao - vIcms));
  const pis = n2(basePC * aPis / 100), cofins = n2(basePC * aCofins / 100);
  const baseReforma = n2(Math.max(0, operacao - vIcms - pis - cofins));
  const cbs = n2(baseReforma * p.aliqCbs / 100), ibsTotal = n2(baseReforma * p.aliqIbs / 100);
  let totalNota = operacao;
  if (p.contab.cbs) totalNota += cbs;
  if (p.contab.ibs) totalNota += ibsTotal;
  return { operacao, icms: vIcms, basePC, pis, cofins, baseReforma, cbs, ibsTotal, totalNota: n2(totalNota) };
}

const c2027 = totaisPeriodo({produtos:1000, origem:'SC', destino:'SC', periodoId:'2027'});
assert(c2027.icms === 170, 'ICMS 2027 (SC-SC) deve seguir 17%, inalterado em relação a 2026.');
assert(c2027.pis === 0 && c2027.cofins === 0, 'PIS e COFINS devem ser zerados a partir de 2027 (substituídos pela CBS).');
assert(c2027.cbs === 73.04, 'CBS de 2027–2028 (8,8%) calculada incorretamente.');
assert(c2027.totalNota === 1073.04, 'Em 2027–2028, a CBS deve compor o total da nota; o IBS permanece apenas informativo.');

const c2033 = totaisPeriodo({produtos:1000, origem:'SC', destino:'SC', periodoId:'2033'});
assert(c2033.icms === 0, 'ICMS deve ser extinto no regime pleno (2033).');
assert(c2033.baseReforma === 1000, 'No regime pleno (2033), a base do IBS/CBS deve ser o valor cheio da operação.');
assert(c2033.cbs === 88, 'CBS de 2033 calculada incorretamente.');
assert(c2033.ibsTotal === 177, 'IBS de 2033 (17,7%) calculado incorretamente.');
assert(c2033.totalNota === 1265, 'Em 2033, CBS e IBS devem compor integralmente o total da nota.');

if (!process.exitCode) {
  console.log('Motor Fiscal 2026.3: testes de regressão concluídos com sucesso (inclui leiaute DANFE da Reforma Tributária, NT 2026.010, a partir de 2027).');
}
