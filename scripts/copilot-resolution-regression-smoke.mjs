import assert from "node:assert/strict";
import { finalizeCopilotResolution } from "../src-server/ai/copilot.js";

let checks = 0;
const check = (condition, message) => { assert.ok(condition, message); checks += 1; };
const client = (id, name, phone, completeness = 2) => ({ entity: "client", id, label: name, identityName: name.toLowerCase(), identityPhone: phone, recordCompleteness: completeness });
const pet = (id, alias, owner, phone, completeness) => ({ entity: "pet", id, label: alias, identityAlias: alias.toLowerCase(), identityOwner: owner.toLowerCase(), identityPhone: phone, recordCompleteness: completeness });

const exact = finalizeCopilotResolution([pet(1, "Бадди", "Анна", "7999", 3), pet(1, "Бадди", "Анна", "7999", 1)], []);
check(exact.candidates.length === 1 && exact.candidates[0].id === 1, "same physical record is emitted once");

const duplicateClient = finalizeCopilotResolution([client(10, "Анна Кузнецова", "79996667744", 2), client(11, "Анна Кузнецова", "79996667744", 1)], []);
check(duplicateClient.candidates.length === 1 && duplicateClient.candidates[0].id === 10 && duplicateClient.candidates[0].duplicateCount === 2, "technical client duplicate is grouped and richer record wins");

const namesakes = finalizeCopilotResolution([client(10, "Анна Кузнецова", "7111", 2), client(11, "Анна Кузнецова", "7222", 2)], []);
check(namesakes.candidates.length === 2, "namesakes with different phones remain ambiguous");

const duplicatePet = finalizeCopilotResolution([pet(20, "Бадди", "Анна Кузнецова", "79996667744", 3), pet(21, "Бадди", "Анна Кузнецова", "79996667744", 0)], []);
check(duplicatePet.candidates.length === 1 && duplicatePet.candidates[0].id === 20 && duplicatePet.candidates[0].duplicateCount === 2, "incomplete pet duplicate is grouped and complete record wins");

const realNamesakePets = finalizeCopilotResolution([pet(20, "Мурка", "Анна", "7999", 3), pet(21, "Мурка", "Анна", "7999", 2)], []);
check(realNamesakePets.candidates.length === 2, "two complete same-name pets are never silently merged");

const differentOwners = finalizeCopilotResolution([pet(20, "Барсик", "Анна", "7111", 3), pet(21, "Барсик", "Мария", "7222", 0)], []);
check(differentOwners.candidates.length === 2, "same pet alias under different owners remains ambiguous");

const sourceDedup = finalizeCopilotResolution([], [{ object: "pets", recordId: 1, fields: ["alias"] }, { object: "pets", recordId: 1, fields: ["alias"] }, { object: "pets", recordId: 1, fields: ["alias"], relation: "page_context" }]);
check(sourceDedup.sources.length === 2, "duplicate sources collapse while distinct provenance remains");
check(!JSON.stringify(duplicatePet).includes("identityPhone") && !JSON.stringify(duplicatePet).includes("recordCompleteness"), "internal identity evidence is not returned to UI");

console.log(JSON.stringify({ ok: true, checks }));
