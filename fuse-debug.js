
import Fuse from 'fuse.js';
const pets = [{ id: 1, name: 'Саймон Барсик' }];
const clients = [{ id: 1, name: 'Иванов Антон Сергеевич' }];
const fusePets = new Fuse(pets, { keys: ['name'], threshold: 0.3, ignoreLocation: true, includeScore: true });
const fuseClients = new Fuse(clients, { keys: ['name'], threshold: 0.3, ignoreLocation: true, includeScore: true });
console.log('Pet барсик:', fusePets.search('барсик'));
console.log('Client нтон:', fuseClients.search('нтон'));

