// Готовые печатные шаблоны Heew «из коробки».
// Используют единые классы Heew Print (.heew-meta, .heew-note, .heew-checklist, .heew-signatures)
// и серверные переменные {{...}}.

export const DEFAULT_SYSTEM_TEMPLATES = [
  {
    key: "invoice",
    name: "Счёт на оплату",
    formType: "invoice",
    contentHtml: `
<h1>Счёт на оплату №{{invoice.id}} от {{invoice.date}}</h1>
<div class="heew-meta">
  <div class="heew-meta__item"><span class="heew-meta__label">Плательщик</span><span class="heew-meta__value">{{client.full_name}}</span></div>
  <div class="heew-meta__item"><span class="heew-meta__label">Телефон</span><span class="heew-meta__value">{{client.phone}}</span></div>
  <div class="heew-meta__item"><span class="heew-meta__label">Пациент</span><span class="heew-meta__value">{{pet.alias}} ({{pet.type}})</span></div>
  <div class="heew-meta__item"><span class="heew-meta__label">Филиал и врач</span><span class="heew-meta__value">{{invoice.branch}} · {{invoice.doctor}}</span></div>
  <div class="heew-meta__item"><span class="heew-meta__label">Срок оплаты</span><span class="heew-meta__value">{{invoice.due_date}}</span></div>
  <div class="heew-meta__item"><span class="heew-meta__label">Статус</span><span class="heew-meta__value">{{invoice.status}}</span></div>
</div>
{{invoice.items_table}}
<p><strong>Всего к оплате:</strong> {{invoice.amount}} ({{invoice.amount_words}}).</p>
<p>Оплачено: <strong>{{invoice.paid}}</strong> · Остаток к оплате: <strong>{{invoice.debt}}</strong>.</p>
{{invoice.payments_table}}
<div class="heew-note"><strong>Реквизиты для оплаты:</strong> {{clinic.requisites}}. {{clinic.bank_requisites}}</div>
<p>{{invoice.notes}}</p>
<div class="heew-signatures">
  <div>
    <div class="heew-signatures__label">{{clinic.director_title}}</div>
    <div class="heew-signatures__slot">{{clinic.stamp_signature}}</div>
    <div class="heew-signatures__line"></div>
    <div class="heew-signatures__caption"><span>Подпись / М.П.</span><span>{{clinic.director_name}}</span></div>
  </div>
  <div>
    <div class="heew-signatures__label">Заказчик (владелец)</div>
    <div class="heew-signatures__slot"></div>
    <div class="heew-signatures__line"></div>
    <div class="heew-signatures__caption"><span>Подпись</span><span>{{client.full_name}}</span></div>
  </div>
</div>`.trim(),
  },
  {
    key: "invoice_act",
    name: "Акт оказанных ветеринарных услуг",
    formType: "invoice",
    contentHtml: `
<h1>Акт оказанных услуг №{{invoice.id}} от {{invoice.date}}</h1>
<p><strong>Исполнитель:</strong> {{clinic.requisites}}</p>
<p><strong>Заказчик:</strong> {{client.full_name}}, тел. {{client.phone}}. <strong>Пациент:</strong> {{pet.alias}} ({{pet.type}}, {{pet.breed}}).</p>
<h2>Перечень оказанных услуг и расходных материалов</h2>
{{invoice.items_table}}
<p>Всего оказано услуг на сумму <strong>{{invoice.amount}}</strong> ({{invoice.amount_words}}). НДС не облагается / в соответствии с системой налогообложения исполнителя.</p>
<div class="heew-note">Вышеперечисленные ветеринарные услуги выполнены полностью и в срок. Заказчик претензий по объёму, качеству и срокам оказания услуг не имеет.</div>
<div class="heew-signatures">
  <div>
    <div class="heew-signatures__label">От Исполнителя ({{clinic.director_title}})</div>
    <div class="heew-signatures__slot">{{clinic.stamp_signature}}</div>
    <div class="heew-signatures__line"></div>
    <div class="heew-signatures__caption"><span>Подпись / М.П.</span><span>{{clinic.director_name}}</span></div>
  </div>
  <div>
    <div class="heew-signatures__label">От Заказчика</div>
    <div class="heew-signatures__slot"></div>
    <div class="heew-signatures__line"></div>
    <div class="heew-signatures__caption"><span>Подпись</span><span>{{client.full_name}}</span></div>
  </div>
</div>`.trim(),
  },
  {
    key: "client",
    name: "Карточка клиента и питомца",
    formType: "client",
    contentHtml: `
<h1>Карточка клиента №{{client.id}}</h1>
<div class="heew-meta">
  <div class="heew-meta__item"><span class="heew-meta__label">Владелец</span><span class="heew-meta__value">{{client.full_name}}</span></div>
  <div class="heew-meta__item"><span class="heew-meta__label">Телефон</span><span class="heew-meta__value">{{client.phone}}</span></div>
  <div class="heew-meta__item"><span class="heew-meta__label">Email</span><span class="heew-meta__value">{{client.email}}</span></div>
  <div class="heew-meta__item"><span class="heew-meta__label">Адрес</span><span class="heew-meta__value">{{client.address}}</span></div>
  <div class="heew-meta__item"><span class="heew-meta__label">Паспорт</span><span class="heew-meta__value">{{client.passport}}</span></div>
  <div class="heew-meta__item"><span class="heew-meta__label">Дата оформления</span><span class="heew-meta__value">{{document.date}}</span></div>
</div>
<h2>Сведения о питомце</h2>
<div class="heew-meta">
  <div class="heew-meta__item"><span class="heew-meta__label">Кличка</span><span class="heew-meta__value">{{pet.alias}}</span></div>
  <div class="heew-meta__item"><span class="heew-meta__label">Вид</span><span class="heew-meta__value">{{pet.type}}</span></div>
  <div class="heew-meta__item"><span class="heew-meta__label">Порода</span><span class="heew-meta__value">{{pet.breed}}</span></div>
  <div class="heew-meta__item"><span class="heew-meta__label">Пол</span><span class="heew-meta__value">{{pet.sex}}</span></div>
  <div class="heew-meta__item"><span class="heew-meta__label">Дата рождения</span><span class="heew-meta__value">{{pet.birthday}}</span></div>
</div>
<div class="heew-note">Достоверность указанных сведений подтверждаю. Обязуюсь своевременно уведомлять клинику об изменении контактных данных.</div>
<div class="heew-signatures">
  <div>
    <div class="heew-signatures__label">Администратор клиники</div>
    <div class="heew-signatures__slot"></div>
    <div class="heew-signatures__line"></div>
    <div class="heew-signatures__caption"><span>Подпись</span><span>{{document.date}}</span></div>
  </div>
  <div>
    <div class="heew-signatures__label">Владелец питомца</div>
    <div class="heew-signatures__slot"></div>
    <div class="heew-signatures__line"></div>
    <div class="heew-signatures__caption"><span>Подпись</span><span>{{client.full_name}}</span></div>
  </div>
</div>`.trim(),
  },
  {
    key: "agreement",
    name: "Договор оказания ветеринарных услуг",
    formType: "agreement",
    contentHtml: `
<h1>Договор на оказание ветеринарных услуг</h1>
<div class="heew-meta">
  <div class="heew-meta__item"><span class="heew-meta__label">Дата заключения</span><span class="heew-meta__value">{{document.date}}</span></div>
  <div class="heew-meta__item"><span class="heew-meta__label">Место заключения</span><span class="heew-meta__value">{{clinic.address}}</span></div>
</div>
<p><strong>{{clinic.legal_name}}</strong>, именуемое в дальнейшем «Исполнитель», в лице {{clinic.director_title}} {{clinic.director_name}}, с одной стороны, и <strong>{{client.full_name}}</strong> (паспорт: {{client.passport}}), именуемый(ая) в дальнейшем «Заказчик», с другой стороны, заключили настоящий договор о нижеследующем:</p>
<h2>1. Предмет договора</h2>
<p>Исполнитель обязуется по поручению Заказчика оказывать ветеринарные услуги (профилактические, диагностические, лечебные и хирургические) питомцу <strong>{{pet.alias}}</strong> ({{pet.type}}, порода: {{pet.breed}}), а Заказчик обязуется своевременно оплачивать оказанные услуги в соответствии с действующим прейскурантом Исполнителя.</p>
<h2>2. Права и обязанности сторон</h2>
<ul>
  <li>Исполнитель проводит осмотр, диагностику и лечебные манипуляции с согласия Заказчика и информирует о предполагаемой стоимости и прогнозе лечения.</li>
  <li>Заказчик обязуется предоставлять достоверные сведения о состоянии здоровья, аллергиях и перенесённых заболеваниях питомца, а также соблюдать назначения лечащего врача.</li>
</ul>
<h2>3. Стоимость и порядок расчётов</h2>
<p>Стоимость услуг определяется по действующему прейскуранту клиники. Оплата производится по факту оказания услуг либо в порядке предварительного аванса на основании выставленного счёта.</p>
<h2>4. Реквизиты и подписи сторон</h2>
<div class="heew-meta">
  <div class="heew-meta__item"><span class="heew-meta__label">Исполнитель</span><span class="heew-meta__value">{{clinic.requisites}}</span></div>
  <div class="heew-meta__item"><span class="heew-meta__label">Заказчик</span><span class="heew-meta__value">{{client.full_name}}, тел. {{client.phone}}, {{client.address}}</span></div>
</div>
<div class="heew-signatures">
  <div>
    <div class="heew-signatures__label">Исполнитель</div>
    <div class="heew-signatures__slot">{{clinic.stamp_signature}}</div>
    <div class="heew-signatures__line"></div>
    <div class="heew-signatures__caption"><span>Подпись / М.П.</span><span>{{clinic.director_name}}</span></div>
  </div>
  <div>
    <div class="heew-signatures__label">Заказчик</div>
    <div class="heew-signatures__slot"></div>
    <div class="heew-signatures__line"></div>
    <div class="heew-signatures__caption"><span>Подпись</span><span>{{client.full_name}}</span></div>
  </div>
</div>`.trim(),
  },
  {
    key: "consent",
    name: "Согласие на обработку персональных данных",
    formType: "consent",
    contentHtml: `
<h1>Согласие на обработку персональных данных</h1>
<p>Я, <strong>{{client.full_name}}</strong>, паспорт: {{client.passport}}, проживающий(ая) по адресу: {{client.address}}, телефон: {{client.phone}}, настоящим свободно, своей волей и в своём интересе даю согласие <strong>{{clinic.legal_name}}</strong> ({{clinic.address}}) на обработку моих персональных данных в соответствии с Федеральным законом № 152-ФЗ «О персональных данных».</p>
<h2>Цели обработки</h2>
<ul class="heew-checklist">
  <li>Ведение электронной медицинской карты питомца ({{pet.alias}}) и истории обращений;</li>
  <li>Оформление договоров, счетов, актов и финансовых документов;</li>
  <li>Направление напоминаний о приёмах, результатах анализов и плановых вакцинациях.</li>
</ul>
<div class="heew-note">Настоящее согласие действует до момента его отзыва путём направления письменного заявления в адрес клиники.</div>
<div class="heew-signatures">
  <div>
    <div class="heew-signatures__label">Дата подписания</div>
    <div class="heew-signatures__slot"></div>
    <div class="heew-signatures__line"></div>
    <div class="heew-signatures__caption"><span>Дата</span><span>{{document.date}}</span></div>
  </div>
  <div>
    <div class="heew-signatures__label">Субъект персональных данных</div>
    <div class="heew-signatures__slot"></div>
    <div class="heew-signatures__line"></div>
    <div class="heew-signatures__caption"><span>Подпись</span><span>{{client.full_name}}</span></div>
  </div>
</div>`.trim(),
  },
  {
    key: "medical_record",
    name: "Выписка / Протокол приёма",
    formType: "medical_record",
    contentHtml: `
<h1>Протокол ветеринарного приёма</h1>
<div class="heew-meta">
  <div class="heew-meta__item"><span class="heew-meta__label">Дата приёма</span><span class="heew-meta__value">{{medical.date}}</span></div>
  <div class="heew-meta__item"><span class="heew-meta__label">Лечащий врач</span><span class="heew-meta__value">{{medical.doctor}}</span></div>
  <div class="heew-meta__item"><span class="heew-meta__label">Владелец</span><span class="heew-meta__value">{{client.full_name}} · {{client.phone}}</span></div>
  <div class="heew-meta__item"><span class="heew-meta__label">Питомец</span><span class="heew-meta__value">{{pet.alias}} ({{pet.type}}, {{pet.breed}}, {{pet.sex}})</span></div>
  <div class="heew-meta__item"><span class="heew-meta__label">Вес</span><span class="heew-meta__value">{{medical.weight}}</span></div>
  <div class="heew-meta__item"><span class="heew-meta__label">Температура</span><span class="heew-meta__value">{{medical.temperature}}</span></div>
</div>
<h2>Жалобы и анамнез</h2>
<p>{{medical.complaint}}</p>
<h2>Результаты осмотра</h2>
<p>{{medical.description}}</p>
<h2>Диагноз</h2>
<div class="heew-note">{{medical.diagnosis}}</div>
<h2>Назначения и рекомендации</h2>
<p>{{medical.recommendation}}</p>
<div class="heew-signatures">
  <div>
    <div class="heew-signatures__label">Ветеринарный врач</div>
    <div class="heew-signatures__slot">{{clinic.stamp_signature}}</div>
    <div class="heew-signatures__line"></div>
    <div class="heew-signatures__caption"><span>Подпись / М.П.</span><span>{{medical.doctor}}</span></div>
  </div>
  <div>
    <div class="heew-signatures__label">С назначениями ознакомлен(а)</div>
    <div class="heew-signatures__slot"></div>
    <div class="heew-signatures__line"></div>
    <div class="heew-signatures__caption"><span>Подпись владельца</span><span>{{client.full_name}}</span></div>
  </div>
</div>`.trim(),
  },
  {
    key: "vaccination",
    name: "Сертификат вакцинации",
    formType: "vaccination",
    contentHtml: `
<h1>Сведения о проведённой вакцинации</h1>
<div class="heew-meta">
  <div class="heew-meta__item"><span class="heew-meta__label">Владелец</span><span class="heew-meta__value">{{client.full_name}} · {{client.phone}}</span></div>
  <div class="heew-meta__item"><span class="heew-meta__label">Питомец</span><span class="heew-meta__value">{{pet.alias}} ({{pet.type}}, {{pet.breed}})</span></div>
  <div class="heew-meta__item"><span class="heew-meta__label">Дата рождения</span><span class="heew-meta__value">{{pet.birthday}}</span></div>
  <div class="heew-meta__item"><span class="heew-meta__label">Дата выдачи</span><span class="heew-meta__value">{{document.date}}</span></div>
</div>
<h2>Данные о препарате</h2>
<table>
  <thead>
    <tr>
      <th>Дата вакцинации</th>
      <th>Вакцина</th>
      <th>Серия / партия</th>
      <th>Следующая ревакцинация</th>
      <th>Врач</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>{{vaccination.date}}</td>
      <td>{{vaccination.vaccine}}</td>
      <td>{{vaccination.batch}}</td>
      <td>{{vaccination.next_date}}</td>
      <td>{{vaccination.doctor}}</td>
    </tr>
  </tbody>
</table>
<div class="heew-note">Перед вакцинацией проведён клинический осмотр животного. Противопоказаний не выявлено.</div>
<div class="heew-signatures">
  <div>
    <div class="heew-signatures__label">Ветеринарный врач</div>
    <div class="heew-signatures__slot">{{clinic.stamp_signature}}</div>
    <div class="heew-signatures__line"></div>
    <div class="heew-signatures__caption"><span>Подпись / М.П.</span><span>{{vaccination.doctor}}</span></div>
  </div>
  <div>
    <div class="heew-signatures__label">Владелец питомца</div>
    <div class="heew-signatures__slot"></div>
    <div class="heew-signatures__line"></div>
    <div class="heew-signatures__caption"><span>Подпись</span><span>{{client.full_name}}</span></div>
  </div>
</div>`.trim(),
  },
];
