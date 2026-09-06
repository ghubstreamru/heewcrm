import { spawn } from 'node:child_process';
import { mkdtemp, copyFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import PizZip from 'pizzip';

const projectRoot = path.resolve(import.meta.dirname, '..');
const tempDir = await mkdtemp(path.join(os.tmpdir(), 'heew-clients-smoke-'));
const sourceDatabase = process.env.CLIENTS_SMOKE_DATABASE || path.join(projectRoot, 'database.sqlite');
try {
  await copyFile(sourceDatabase, path.join(tempDir, 'database.sqlite'));
} catch (error) {
  if (process.env.CLIENTS_SMOKE_DATABASE || error?.code !== 'ENOENT') throw error;
  // A clean checkout has no local database. NODE_ENV=test seeds the isolated database.
}

const port = 5100;
const baseUrl = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [path.join(projectRoot, 'server.js')], {
  cwd: tempDir,
  env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), NODE_ENV: 'test' },
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true
});

let stderr = '';
server.stderr.on('data', (chunk) => { stderr += chunk.toString(); });

const waitForServer = async () => {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try { if ((await fetch(`${baseUrl}/api/settings`)).ok) return; } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Test server did not start. ${stderr}`);
};

const request = async (url, options = {}, cookie = '') => {
  const headers = new Headers(options.headers || {});
  if (cookie) headers.set('Cookie', cookie);
  const response = await fetch(`${baseUrl}${url}`, { ...options, headers });
  const body = await response.json().catch(() => ({}));
  return { response, body };
};

const login = async (identifier, password) => {
  const result = await request('/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier, password })
  });
  if (!result.response.ok) throw new Error(`Login failed: ${JSON.stringify(result.body)}`);
  const cookie = (result.response.headers.get('set-cookie') || '').split(';')[0];
  if (result.body.requiresWorkspaceSelection && Array.isArray(result.body.workspaces) && result.body.workspaces.length > 0) {
    const targetWorkspace = result.body.workspaces.find((w) => w.role === 'super_admin') || result.body.workspaces[0];
    const selectRes = await request('/api/auth/select-workspace', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ membershipId: targetWorkspace.id }),
    }, cookie);
    if (!selectRes.response.ok) throw new Error(`Select workspace failed: ${JSON.stringify(selectRes.body)}`);
  }
  return cookie;
};

try {
  await waitForServer();
  const ownerCookie = await login('owner@ibolit.ru', 'owner123');
  if (process.env.CLIENTS_METADATA_WRITE === '1') {
    const adminCookie = await login('admin@heew.com', 'admin123');
    for (const code of ['metadata_registry_read', 'metadata_shadow_read', 'metadata_ui', 'metadata_write']) {
      const enabled = await request(
        `/api/admin/clinics/myclinic/feature-flags/${code}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled: true, reason: 'Metadata write smoke', confirm: true }),
        },
        adminCookie,
      );
      if (!enabled.response.ok) throw new Error(`Metadata write flag failed: ${code}`);
    }
  }

  const branches = await request('/api/branches', {}, ownerCookie);
  if (!branches.response.ok || branches.body.items.length !== 3) throw new Error('Branches API failed');

  const templates = await request('/api/document-templates', {}, ownerCookie);
  if (!templates.response.ok || templates.body.items.length < 3) throw new Error('System document templates failed');
  for (const formType of ['client', 'agreement', 'consent', 'invoice', 'medical_record', 'vaccination']) {
    if (!templates.body.items.some((item) => item.formType === formType)) throw new Error(`System template type is missing: ${formType}`);
  }
  const printSettings = await request('/api/print-settings', {}, ownerCookie);
  if (!printSettings.response.ok) throw new Error('Print settings API failed');
  const savedPrintSettings = await request('/api/print-settings', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ legalName: 'Тестовая клиника', inn: '7700000000', accentColor: '#2563eb' })
  }, ownerCookie);
  if (!savedPrintSettings.response.ok) throw new Error('Print settings save failed');
  const duplicatedTemplate = await request(`/api/document-templates/${templates.body.items[0].id}/duplicate`, { method: 'POST' }, ownerCookie);
  if (!duplicatedTemplate.response.ok) throw new Error('Template duplication failed');
  const updatedTemplate = await request(`/api/document-templates/${duplicatedTemplate.body.id}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Smoke template', formType: 'client', contentHtml: '<h1>{{client.full_name}}</h1><p>{{pet.alias}}</p>' })
  }, ownerCookie);
  if (!updatedTemplate.response.ok || updatedTemplate.body.version !== 2) throw new Error('Template version update failed');
  const approvedTemplate = await request(`/api/document-templates/${duplicatedTemplate.body.id}/approve`, { method: 'POST' }, ownerCookie);
  if (!approvedTemplate.response.ok || approvedTemplate.body.version !== 2) throw new Error('Template approval failed');
  const removableTemplate = await request('/api/document-templates', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Remove me', formType: 'invoice', format: 'html', contentHtml: '<p>unused</p>' })
  }, ownerCookie);
  const removedTemplate = await request(`/api/document-templates/${removableTemplate.body.id}`, { method: 'DELETE' }, ownerCookie);
  if (!removedTemplate.response.ok) throw new Error('Unused template deletion failed');

  const docxZip = new PizZip();
  docxZip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  docxZip.folder('_rels').file('.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  docxZip.folder('word').file('document.xml', '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>{{client.full_name}}</w:t></w:r></w:p><w:sectPr/></w:body></w:document>');
  const docxTemplate = await request('/api/document-templates', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Smoke DOCX', formType: 'consent', format: 'docx', docxTemplateBase64: docxZip.generate({ type: 'base64' }) })
  }, ownerCookie);
  if (!docxTemplate.response.ok) throw new Error(`DOCX template creation failed: ${JSON.stringify(docxTemplate.body)}`);
  const approvedDocx = await request(`/api/document-templates/${docxTemplate.body.id}/approve`, { method: 'POST' }, ownerCookie);
  if (!approvedDocx.response.ok) throw new Error('DOCX template approval failed');

  const migrated = await request('/api/clients?limit=100', {}, ownerCookie);
  if (!migrated.response.ok || migrated.body.total < 7) throw new Error(`Legacy client migration failed: ${JSON.stringify(migrated.body)}`);
  const legacyClient = migrated.body.items.find((item) => item.petNames);
  if (!legacyClient) throw new Error('Migrated pets are missing');
  if (!Array.isArray(legacyClient.pets) || legacyClient.pets.length !== 1) throw new Error('Client pet summaries are missing');
  if (!legacyClient.pets[0].id || !legacyClient.pets[0].alias || !legacyClient.pets[0].type) throw new Error('Client pet summary contract is incomplete');

  const searchByPet = await request(`/api/clients?query=${encodeURIComponent(legacyClient.petNames)}&limit=100`, {}, ownerCookie);
  if (!searchByPet.response.ok || searchByPet.body.total < 1) throw new Error('Pet search failed');

  const detail = await request(`/api/clients/${legacyClient.id}`, {}, ownerCookie);
  if (!detail.response.ok || detail.body.pets.length !== 1) throw new Error('Client detail failed');

  const admissions = await request(`/api/clients/${legacyClient.id}/admissions`, {}, ownerCookie);
  const invoices = await request(`/api/clients/${legacyClient.id}/invoices`, {}, ownerCookie);
  const payments = await request(`/api/clients/${legacyClient.id}/payments`, {}, ownerCookie);
  const medical = await request(`/api/clients/${legacyClient.id}/medical-records`, {}, ownerCookie);
  const contacts = await request(`/api/clients/${legacyClient.id}/contacts`, {}, ownerCookie);
  if (!admissions.response.ok || !invoices.response.ok || !payments.response.ok || !medical.response.ok || !contacts.response.ok) throw new Error('Related history API failed');

  const contractField = await request('/api/client-fields', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Номер договора', fieldType: 'text' })
  }, ownerCookie);
  const segmentField = await request('/api/client-fields', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Сегмент', fieldType: 'select', options: ['Стандарт', 'Премиум'] })
  }, ownerCookie);
  if (!contractField.response.ok || !segmentField.response.ok) throw new Error('Client custom field creation failed');
  const fields = await request('/api/client-fields', {}, ownerCookie);
  if (!fields.response.ok || fields.body.items.length < 2) throw new Error('Client custom field list failed');

  const unsupportedFieldDefinition = await request('/api/client-fields', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      name: 'Legacy relation', fieldType: 'text', relationTarget: 'membership'
    })
  }, ownerCookie);
  if (unsupportedFieldDefinition.response.status !== 400) throw new Error('Legacy custom field contract accepted an unsupported property');

  const unsupportedFieldType = await request('/api/client-fields', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Legacy formula', fieldType: 'formula' })
  }, ownerCookie);
  if (unsupportedFieldType.response.status !== 400) throw new Error('Legacy custom field contract accepted an unsupported type');

  const fieldTypeMutation = await request(`/api/client-fields/${contractField.body.field.id}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Номер договора', fieldType: 'number', options: [] })
  }, ownerCookie);
  if (fieldTypeMutation.response.status !== 400) throw new Error('Legacy custom field type mutation was not blocked');

  const fieldsAfterRejectedChanges = await request('/api/client-fields', {}, ownerCookie);
  const unchangedContractField = fieldsAfterRejectedChanges.body.items.find((item) => item.id === contractField.body.field.id);
  if (fieldsAfterRejectedChanges.body.items.length !== fields.body.items.length || unchangedContractField?.fieldType !== 'text') {
    throw new Error('Rejected legacy custom field changes modified definitions');
  }

  const created = await request('/api/clients', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      fullName: 'Тестовый Клиент', phone: '+7 999 000-11-22', email: 'client-smoke@heew.test',
      homePhone: '123-45-67', workPhone: '765-43-21', primaryBranchId: branches.body.items[0].id,
      city: 'Москва', address: 'Тестовая улица', zip: '101000', apartment: '7', clientType: 'temporary',
      passportSeries: '4500', passportNumber: '123456', passportIssuedBy: 'Тестовый орган', passportIssuedAt: '2020-01-02', note: 'Smoke test'
      , birthDate: '1988-03-04', gender: 'female', secondaryEmail: 'second@heew.test', preferredContact: 'messenger',
      preferredContactTime: 'После 18:00', country: 'Россия', region: 'Московская область', district: 'Центральный',
      building: '2', entrance: '3', floor: '4', emergencyContactName: 'Контакт Smoke', emergencyContactPhone: '+79990000000',
      emergencyContactRelation: 'Супруг', journalNumber: 'J-SMOKE', labNumber: 'L-SMOKE', loyaltyCardNumber: 'LOYAL-SMOKE',
      occupation: 'Врач', organizationName: 'ООО Smoke', organizationInn: '7700000000', consentPersonalData: true, consentMarketing: true,
      customValues: { [contractField.body.field.id]: 'DOG-2026-1', [segmentField.body.field.id]: 'Премиум' }
    })
  }, ownerCookie);
  if (!created.response.ok) throw new Error(`Client creation failed: ${JSON.stringify(created.body)}`);
  const clientId = created.body.client.id;
  if (created.body.client.journalNumber !== 'J-SMOKE' || created.body.client.preferredContact !== 'messenger' || !created.body.client.consentPersonalData) throw new Error('Extended client fields failed');
  if (created.body.client.customValues[String(contractField.body.field.id)] !== 'DOG-2026-1') throw new Error('Client custom field value failed');
  if (!created.body.client.manager?.id) throw new Error('Default client manager relation failed');
  const managers = await request('/api/client-managers', {}, ownerCookie);
  if (!managers.response.ok || !managers.body.items.length || managers.body.items.some((item) => item.roleCode === 'client')) throw new Error('Active client manager options failed');
  const doctorManager = managers.body.items.find((item) => item.roleCode === 'doctor');
  if (!doctorManager) throw new Error('Doctor manager option is missing');
  const assignedManager = await request(`/api/clients/${clientId}/manager`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ membershipId: doctorManager.id })
  }, ownerCookie);
  if (!assignedManager.response.ok || assignedManager.body.manager.id !== doctorManager.id) throw new Error('Client manager assignment failed');
  const doctorCookie = await login('anna@ibolit.ru', 'doctor123');
  const doctorDetail = await request(`/api/clients/${clientId}`, {}, doctorCookie);
  if (!doctorDetail.response.ok || doctorDetail.body.client.manager.id !== doctorManager.id) throw new Error('Doctor manager read permission failed');
  const forbiddenManagerChange = await request(`/api/clients/${clientId}/manager`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ membershipId: created.body.client.manager.id })
  }, doctorCookie);
  if (forbiddenManagerChange.response.status !== 403) throw new Error('Doctor changed client manager');
  const invalidManager = await request(`/api/clients/${clientId}/manager`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ membershipId: 999999 })
  }, ownerCookie);
  if (invalidManager.response.status !== 400) throw new Error('Invalid manager was accepted');

  const structuredCustomValue = await request(`/api/clients/${clientId}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      fullName: 'Тестовый Клиент', phone: '+7 999 000-11-22', email: 'client-smoke@heew.test',
      customValues: { [contractField.body.field.id]: { relationId: 1 } }
    })
  }, ownerCookie);
  if (structuredCustomValue.response.status !== 400) throw new Error('Legacy custom field accepted a structured value');

  const invalidCustomValuesContainer = await request('/api/clients', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      fullName: 'Некорректный контейнер', phone: '+7 999 000-11-23', customValues: []
    })
  }, ownerCookie);
  if (invalidCustomValuesContainer.response.status !== 400) throw new Error('Legacy custom fields accepted an array value container');

  const duplicate = await request('/api/clients', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fullName: 'Дубль', phone: '+7 999 000-11-22' })
  }, ownerCookie);
  if (duplicate.response.status !== 409) throw new Error('Duplicate protection failed');

  const updated = await request(`/api/clients/${clientId}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      fullName: 'Обновленный Клиент', phone: '+7 999 000-11-22', email: 'client-smoke@heew.test',
      homePhone: '123-45-67', workPhone: '765-43-21', primaryBranchId: branches.body.items[1].id,
      clientType: 'temporary', passportSeries: '4500', passportNumber: '123456', passportIssuedBy: 'Тестовый орган',
      passportIssuedAt: '2020-01-02', discount: 5, vip: true,
      customValues: { [contractField.body.field.id]: 'DOG-2026-2', [segmentField.body.field.id]: 'Стандарт' }
    })
  }, ownerCookie);
  if (!updated.response.ok || updated.body.client.fullName !== 'Обновленный Клиент' || updated.body.client.clientType !== 'temporary' || updated.body.client.passportNumber !== '123456') throw new Error('Client update failed');
  const listWithCustomFields = await request('/api/clients?query=Обновленный', {}, ownerCookie);
  if (listWithCustomFields.body.items[0]?.customValues?.[String(segmentField.body.field.id)] !== 'Стандарт') throw new Error('Custom fields are missing in clients table API');

  const pet = await request(`/api/clients/${clientId}/pets`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ alias: 'Тестик', type: 'Собака', breed: 'Шпиц', sex: 'male', weight: '4.2' })
  }, ownerCookie);
  if (!pet.response.ok) throw new Error('Pet creation failed');
  const petUpdate = await request(`/api/pets/${pet.body.id}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ alias: 'Тестик 2', type: 'Собака', breed: 'Шпиц', sex: 'male', weight: '4.5' })
  }, ownerCookie);
  if (!petUpdate.response.ok) throw new Error('Pet update failed');
  const listWithPetSummary = await request('/api/clients?query=Обновленный', {}, ownerCookie);
  const petSummary = listWithPetSummary.body.items[0]?.pets?.find((item) => item.id === pet.body.id);
  if (petSummary?.alias !== 'Тестик 2' || petSummary.type !== 'Собака') throw new Error('Updated pet summary is missing from clients list');

  const documentPreview = await request(`/api/clients/${clientId}/document-preview`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ templateId: duplicatedTemplate.body.id, petId: pet.body.id })
  }, ownerCookie);
  if (!documentPreview.response.ok || !documentPreview.body.html.includes('Обновленный Клиент') || !documentPreview.body.html.includes('Тестик 2')) throw new Error('Document preview failed');
  const docxPreview = await request(`/api/clients/${clientId}/document-preview`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ templateId: docxTemplate.body.id, petId: pet.body.id })
  }, ownerCookie);
  if (!docxPreview.response.ok || docxPreview.body.format !== 'docx' || !docxPreview.body.fileBase64.startsWith('UEs')) throw new Error('DOCX preview failed');
  const issuedDocx = await request(`/api/clients/${clientId}/documents/issue`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ templateId: docxTemplate.body.id, petId: pet.body.id })
  }, ownerCookie);
  if (!issuedDocx.response.ok || issuedDocx.body.document.format !== 'docx') throw new Error('DOCX immutable issue failed');
  const issuedDocument = await request(`/api/clients/${clientId}/documents/issue`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ templateId: duplicatedTemplate.body.id, petId: pet.body.id })
  }, ownerCookie);
  if (!issuedDocument.response.ok || !/^[a-f0-9]{64}$/.test(issuedDocument.body.document.contentHash)) throw new Error('Immutable document issue failed');
  const issuedDocuments = await request(`/api/clients/${clientId}/documents`, {}, ownerCookie);
  if (!issuedDocuments.response.ok || issuedDocuments.body.items[0]?.id !== issuedDocument.body.document.id) throw new Error('Issued document history failed');
  const issuedSnapshot = await request(`/api/issued-documents/${issuedDocument.body.document.id}`, {}, ownerCookie);
  if (!issuedSnapshot.response.ok || issuedSnapshot.body.document.contentHash !== issuedDocument.body.document.contentHash || !issuedSnapshot.body.document.html.includes('Обновленный Клиент')) throw new Error('Issued snapshot retrieval failed');
  const protectedDelete = await request(`/api/document-templates/${duplicatedTemplate.body.id}`, { method: 'DELETE' }, ownerCookie);
  if (protectedDelete.response.status !== 409) throw new Error('Used template delete protection failed');

  const advancedFilter = await request(
    `/api/clients?phone=9990001122&email=client-smoke&petName=${encodeURIComponent('Тестик 2')}&petType=${encodeURIComponent('Собака')}&breed=${encodeURIComponent('Шпиц')}&sex=male&branchId=${branches.body.items[1].id}`,
    {}, ownerCookie
  );
  if (!advancedFilter.response.ok || advancedFilter.body.total !== 1 || advancedFilter.body.items[0].id !== clientId) {
    throw new Error(`Advanced client filter failed: ${JSON.stringify(advancedFilter.body)}`);
  }

  const deceased = await request(`/api/pets/${pet.body.id}/status`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'deceased', deathDate: '2026-01-02', deathNote: 'Smoke status' })
  }, ownerCookie);
  if (!deceased.response.ok) throw new Error('Pet deceased status failed');
  const activePet = await request(`/api/pets/${pet.body.id}/status`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'active' })
  }, ownerCookie);
  if (!activePet.response.ok) throw new Error('Pet active status failed');

  const targetClient = await request('/api/clients', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fullName: 'Новый Владелец', phone: '+7 999 100-22-33' })
  }, ownerCookie);
  const transfer = await request(`/api/pets/${pet.body.id}/transfer`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clientId: targetClient.body.client.id })
  }, ownerCookie);
  if (!transfer.response.ok) throw new Error('Pet transfer failed');
  const targetDetail = await request(`/api/clients/${targetClient.body.client.id}`, {}, ownerCookie);
  if (!targetDetail.body.pets.some((item) => item.id === pet.body.id)) throw new Error('Transferred pet is missing');

  const clientOptions = await request('/api/client-options', {}, ownerCookie);
  if (!clientOptions.response.ok || !clientOptions.body.items.some((item) => item.id === targetClient.body.client.id)) throw new Error('Client options failed');

  const clientCookie = await login('maria@mail.ru', 'client123');
  const forbidden = await request('/api/clients', {}, clientCookie);
  if (forbidden.response.status !== 403) throw new Error('Client portal role guard failed');
  if ((await request('/api/client-managers', {}, clientCookie)).response.status !== 403) throw new Error('Client portal can list managers');

  const forbiddenFieldDelete = await request(`/api/client-fields/${contractField.body.field.id}`, { method: 'DELETE' }, doctorCookie);
  if (forbiddenFieldDelete.response.status !== 403) throw new Error('Doctor custom field delete guard failed');
  const forbiddenArchive = await request(`/api/clients/${clientId}/archive`, { method: 'POST' }, doctorCookie);
  if (forbiddenArchive.response.status !== 403) throw new Error('Doctor archive role guard failed');

  const cascadePet = await request(`/api/clients/${clientId}/pets`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ alias: 'Каскад', type: 'Кошка', sex: 'female' })
  }, ownerCookie);
  if (!cascadePet.response.ok) throw new Error('Cascade pet fixture failed');
  const appointmentOptions = await request('/api/appointments/options', {}, ownerCookie);
  const cascadeAppointment = await request('/api/appointments', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      clientId, petId: cascadePet.body.id,
      doctorId: appointmentOptions.body.doctors[0].id,
      branchId: appointmentOptions.body.branches[0].id,
      appointmentAt: new Date(Date.now() + 14 * 86400000).toISOString(),
      reason: 'Проверка каскадного архива', status: 'planned', channel: 'phone',
      overrideSchedule: true, overrideReason: 'Проверка каскадного архива'
    })
  }, ownerCookie);
  if (cascadeAppointment.response.status !== 201) throw new Error(`Cascade appointment fixture failed: ${JSON.stringify(cascadeAppointment.body)}`);
  const archiveImpact = await request(`/api/clients/${clientId}/archive-impact`, {}, ownerCookie);
  if (!archiveImpact.response.ok || archiveImpact.body.activePets < 1 || archiveImpact.body.futureAppointments < 1) throw new Error(`Client archive impact failed: ${JSON.stringify(archiveImpact.body)}`);
  if ((await request(`/api/clients/${clientId}/archive-impact`, {}, doctorCookie)).response.status !== 403) throw new Error('Doctor archive impact role guard failed');
  const archiveWithoutReason = await request(`/api/clients/${clientId}/archive`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason: '' }) }, ownerCookie);
  if (archiveWithoutReason.response.status !== 400) throw new Error('Client archive reason validation failed');

  const archived = await request(`/api/clients/${clientId}/archive`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason: 'Неактуальная smoke-запись' }) }, ownerCookie);
  if (!archived.response.ok || archived.body.archivedPets < 1 || archived.body.cancelledAppointments < 1) throw new Error(`Client archive failed: ${JSON.stringify(archived.body)}`);
  const activeAfterArchive = await request('/api/clients?query=Обновленный&status=active', {}, ownerCookie);
  if (activeAfterArchive.body.total !== 0) throw new Error('Archived client is still active');
  const archivedPet = await request(`/api/pets/${cascadePet.body.id}`, {}, ownerCookie);
  if (archivedPet.body.pet?.status !== 'archived') throw new Error('Client archive did not archive active pet');
  const cancelledAppointment = await request(`/api/appointments/${cascadeAppointment.body.appointment.id}`, {}, ownerCookie);
  if (cancelledAppointment.body.appointment?.status !== 'cancelled') throw new Error('Client archive did not cancel future appointment');
  const restored = await request(`/api/clients/${clientId}/restore`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason: 'Smoke restore' }) }, ownerCookie);
  if (!restored.response.ok || restored.body.restoredPets < 1 || restored.body.restoredAppointments !== 0) throw new Error(`Client restore failed: ${JSON.stringify(restored.body)}`);
  const activeAfterRestore = await request('/api/clients?query=Обновленный&status=active', {}, ownerCookie);
  if (activeAfterRestore.body.total !== 1) throw new Error('Restored client is not active');
  const restoredPet = await request(`/api/pets/${cascadePet.body.id}`, {}, ownerCookie);
  if (restoredPet.body.pet?.status !== 'active') throw new Error('Client restore did not restore cascade-archived pet');
  const stillCancelledAppointment = await request(`/api/appointments/${cascadeAppointment.body.appointment.id}`, {}, ownerCookie);
  if (stillCancelledAppointment.body.appointment?.status !== 'cancelled') throw new Error('Client restore unexpectedly restored cancelled appointment');

  const deletedField = await request(`/api/client-fields/${contractField.body.field.id}`, { method: 'DELETE' }, ownerCookie);
  if (!deletedField.response.ok || deletedField.body.valuesRemoved !== 1) throw new Error('Custom field deletion failed');
  const detailAfterFieldDelete = await request(`/api/clients/${clientId}`, {}, ownerCookie);
  if (String(contractField.body.field.id) in detailAfterFieldDelete.body.client.customValues) throw new Error('Deleted custom field value is still present');

  console.log(JSON.stringify({ ok: true, metadataWrite: process.env.CLIENTS_METADATA_WRITE === '1', migratedClients: migrated.body.total, checks: 79 }));
} finally {
  server.kill();
  await new Promise((resolve) => server.once('exit', resolve));
  await rm(tempDir, { recursive: true, force: true });
}
