import { createCharacter, createEntry, createLorebook, emptyWorkspace, newId, now } from './schema';
import type { Workspace } from './types';

export function sampleWorkspace(): Workspace {
  const book = createLorebook('Aurora Vale', [
    createEntry({ title: 'Aurora Vale', keys: ['Aurora Vale', 'the Vale'], constant: true, order: 100,
      content: 'Aurora Vale is a river town built into the terraces of a flooded quarry. Lanterns burn on every stair, and the lower wards flood each spring by design: the water brings the silt, and the silt brings the glass eels the town trades on.' }),
    createEntry({ title: 'Mara Voss', keys: ['Mara', 'Mara Voss', 'the lantern-keeper'], order: 110,
      content: 'Mara Voss keeps the stair-lanterns of Aurora Vale. She is dry-humoured, exact about debts, and quietly terrified of the dark below the lowest ward, where the eels go when the water recedes.' }),
    createEntry({ title: 'Tidebinding', keys: ['tidebinding', 'tidebound'], order: 120,
      content: 'Tidebinding is the Vale craft of knotting a promise into wet rope. A tidebound oath holds while the rope stays damp; letting it dry is a confession that you meant to break it.' }),
  ]);
  book.description = 'Sample lorebook — import your own from Loreweaver (.lwproj) or SillyTavern (World Info JSON).';
  book.tags = ['sample'];

  const card = createCharacter('Mara Voss');
  card.description = 'Mara Voss, lantern-keeper of Aurora Vale. Practical, wry, and exact about debts.';
  card.personality = 'Dry humour, steady hands, hates owing anyone anything.';
  card.scenario = 'Dusk on the flooded stairs of Aurora Vale, lanterns coming on one by one.';
  card.firstMessage = '*Mara hooks the last lantern onto its bracket and looks you over.* "You are either lost, or you owe me money. Which is it?"';
  card.linkedBookIds = [book.id];
  card.tags = ['sample'];

  const ws = emptyWorkspace();
  const projectId = newId('project');
  ws.assets = [book, card];
  ws.projects = [{ id: projectId, name: 'Aurora Vale', description: 'Sample project: one card, one attached book.',
    members: [{ assetId: card.id, role: 'primaryCharacter' }, { assetId: book.id, role: 'attachedBook', weight: 1 }],
    buildTargets: ['sillytavern', 'charx', 'native'], createdAt: now(), updatedAt: now() }];
  ws.activeProjectId = projectId;
  ws.sessions = [{ id: newId('session'), kind: 'editing', title: 'Aurora Vale workspace',
    projectId, assetIds: [book.id, card.id], status: 'active',
    summary: 'Restored tabs and filters will live here. Agent sessions arrive in M4, playtests in M5.',
    createdAt: now(), updatedAt: now() }];
  return ws;
}
