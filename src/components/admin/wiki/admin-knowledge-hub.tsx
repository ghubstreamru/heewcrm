import { useState } from 'react';
import { BookOpen, Wrench } from 'lucide-react';
import { AdminWikiTab } from './admin-wiki-tab';
import { ClientKnowledgeEditor } from './client-knowledge-editor';

export function AdminKnowledgeHub() {
  const [section, setSection] = useState<'clients' | 'operations'>('clients');
  return (
    <div className="space-y-6">
      <div><h1 className="text-2xl font-semibold tracking-tight">База знаний и Wiki</h1><p className="mt-1 text-sm text-muted-foreground">Публичная документация клиентов и внутренняя база команды поддержки.</p></div>
      <div className="flex w-fit items-center rounded-lg bg-muted p-1 text-muted-foreground">
        <button type="button" onClick={() => setSection('clients')} className={`flex h-8 items-center gap-2 rounded-md px-3 text-sm font-medium transition ${section === 'clients' ? 'bg-background text-foreground shadow-sm' : 'hover:text-foreground'}`}><BookOpen className="size-4" />Документация клиентов</button>
        <button type="button" onClick={() => setSection('operations')} className={`flex h-8 items-center gap-2 rounded-md px-3 text-sm font-medium transition ${section === 'operations' ? 'bg-background text-foreground shadow-sm' : 'hover:text-foreground'}`}><Wrench className="size-4" />Внутренняя база</button>
      </div>
      {section === 'clients' ? <ClientKnowledgeEditor /> : <AdminWikiTab />}
    </div>
  );
}
