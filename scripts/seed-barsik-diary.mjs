import sqlite3 from 'sqlite3';
import { open } from 'sqlite';

async function seed() {
  const db = await open({ filename: 'database.sqlite', driver: sqlite3.Database });

  console.log('1. Обновляем статус консультации Барсика до completed...');
  await db.run(
    "UPDATE medical_records SET status = 'completed', completed_at = '2026-09-06 01:00:00' WHERE id = 95"
  );

  console.log('2. Очищаем старые тестовые записи дневника для Барсика (pet_id = 1)...');
  await db.run("DELETE FROM pet_health_diary_entries WHERE pet_id = 1");
  await db.run("DELETE FROM pet_medication_logs WHERE pet_id = 1");

  console.log('3. Добавляем красивые записи дневника...');
  // Запись 1: Сегодня (06.09.2026)
  const entry1 = await db.run(
    `INSERT INTO pet_health_diary_entries
     (clinic_id, pet_id, client_id, author_membership_id, entry_date,
      overall_condition, appetite, activity, temperature, weight, respiratory_rate,
      symptoms_json, notes, triage_level, triage_status,
      reviewed_by_membership_id, reviewed_at, clinical_reply, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      1, 1, 1, 4, '2026-09-06 02:15:00',
      'normal', 'normal', 'normal', 38.6, 4.65, 22,
      '[]', 'Барсик активный, рвоты нет, хорошо поел влажный диетический корм. С удовольствием играет с лазерной указкой.',
      'routine', 'reviewed',
      3, '2026-09-06 02:45:00',
      'Отличная динамика восстановления! Продолжайте курс Омепразола ещё 5 дней. Ждём на контрольный осмотр в четверг.',
      '2026-09-06 02:15:00', '2026-09-06 02:45:00'
    ]
  );

  // Запись 2: Вчера (05.09.2026)
  await db.run(
    `INSERT INTO pet_health_diary_entries
     (clinic_id, pet_id, client_id, author_membership_id, entry_date,
      overall_condition, appetite, activity, temperature, weight, respiratory_rate,
      symptoms_json, notes, triage_level, triage_status,
      reviewed_by_membership_id, reviewed_at, clinical_reply, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      1, 1, 1, 4, '2026-09-05 11:30:00',
      'normal', 'normal', 'normal', 38.7, 4.60, 24,
      '[]', 'Состояние стабильное, аппетит вернулся, воду пьёт в обычном объёме. Живот мягкий.',
      'routine', 'reviewed',
      3, '2026-09-05 12:10:00',
      'Хорошо, продолжайте дробное кормление по графику.',
      '2026-09-05 11:30:00', '2026-09-05 12:10:00'
    ]
  );

  // Запись 3: Позавчера (04.09.2026)
  await db.run(
    `INSERT INTO pet_health_diary_entries
     (clinic_id, pet_id, client_id, author_membership_id, entry_date,
      overall_condition, appetite, activity, temperature, weight, respiratory_rate,
      symptoms_json, notes, triage_level, triage_status,
      reviewed_by_membership_id, reviewed_at, clinical_reply, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      1, 1, 1, 4, '2026-09-04 15:00:00',
      'sluggish', 'low', 'low', 39.0, 4.55, 28,
      '["lethargy","vomiting_once"]', 'После утреннего приёма в клинике поспал, рвота прекратилась, начал понемногу пить воду.',
      'attention', 'reviewed',
      3, '2026-09-04 16:30:00',
      'Принято. Первые сутки вялость допустима. Следите за приёмом Омепразола строго до еды.',
      '2026-09-04 15:00:00', '2026-09-04 16:30:00'
    ]
  );

  console.log('4. Добавляем логи приёма препаратов (adherence streak)...');
  await db.run(
    `INSERT INTO pet_medication_logs
     (clinic_id, pet_id, diary_entry_id, medical_record_item_id, medication_name, dosage, scheduled_date, time_slot, status, logged_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [1, 1, entry1.lastID, 26, 'Омепразол 10 мг', '5 мг (1/2 капсулы)', '2026-09-06', 'morning', 'taken', '2026-09-06 02:10:00']
  );
  await db.run(
    `INSERT INTO pet_medication_logs
     (clinic_id, pet_id, diary_entry_id, medical_record_item_id, medication_name, dosage, scheduled_date, time_slot, status, logged_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [1, 1, null, 26, 'Омепразол 10 мг', '5 мг (1/2 капсулы)', '2026-09-05', 'morning', 'taken', '2026-09-05 09:00:00']
  );
  await db.run(
    `INSERT INTO pet_medication_logs
     (clinic_id, pet_id, diary_entry_id, medical_record_item_id, medication_name, dosage, scheduled_date, time_slot, status, logged_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [1, 1, null, 26, 'Омепразол 10 мг', '5 мг (1/2 капсулы)', '2026-09-04', 'morning', 'taken', '2026-09-04 10:00:00']
  );

  console.log('✅ Данные дневника Барсика успешно актуализированы!');
}

seed().catch(console.error);
