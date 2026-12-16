import { nowMonth, isMonth } from './model.mjs';
import { refreshSettlementChoices, contractChoices, appendContract, contractVendor } from './ui-contracts.mjs';

export function handleContractAction({
  button,
  p,
  projects,
  saveSingleContract,
  openSettlement,
  manageContracts,
  subcontractCorrectionEditor
}) {
  switch (button.dataset.action) {
    case 'correct-contract':
    case 'correct-settlement':
      if (p)
        subcontractCorrectionEditor(p, button.dataset.contractId, button.dataset.action === 'correct-settlement');
      break;
    case 'contract-detail':
      if (p) manageContracts(p);
      break;
    case 'settlement-detail':
      if (p) manageContracts(p, 'settlement', button.dataset.contractId);
      break;
    case 'save-single-contract':
      if (p) saveSingleContract(button, p);
      break;
    case 'add-contract':
    case 'add-same-vendor': {
      const form = button.form;
      const project = projects.find((item) => item.id === form.dataset.id) ?? {};
      const row = button.closest('.contract-draft');
      const vendor = row ? contractVendor(row) : '';
      const next = appendContract(form, project, '', vendor);
      next.querySelector(vendor ? '[name=title]' : '[name=vendorSelect]').focus();
      break;
    }
    case 'pick-settlement': {
      const form = button.form;
      const project = projects.find((item) => item.id === form.dataset.id) ?? {};
      const contract = contractChoices(project, form).find((item) => item.id === button.dataset.contractId);
      const reported = form.elements['actual-settlement']?.value.trim();
      if (contract)
        openSettlement(
          form,
          project,
          contract,
          isMonth(reported) ? reported : form.id === 'progress' ? '' : nowMonth()
        );
      break;
    }
    case 'remove-contract':
    case 'remove-settlement': {
      const form = button.form;
      button.closest(button.dataset.action === 'remove-contract' ? '.contract-draft' : '.settlement-draft').remove();
      refreshSettlementChoices(projects.find((item) => item.id === form.dataset.id) ?? {}, form);
      break;
    }
    default:
      return false;
  }
  return true;
}
