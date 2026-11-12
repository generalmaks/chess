import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { ANALYSIS_IMPORT_KEY, AnalysisImport } from '../../core/analysis-import';
import { Stockfish } from '../../core/stockfish';
import { Analysis } from './analysis';

class FakeStockfish {
  analyse() {}
  stop() {}
}

// Protected members are exercised directly; the component is the unit under test.
type AnalysisInternals = any;

describe('Analysis', () => {
  let component: AnalysisInternals;

  beforeEach(() => {
    const imported: AnalysisImport = {
      moves: ['e2e4', 'e7e5', 'g1f3', 'b8c6'],
      whiteName: 'Alice',
      blackName: 'Bob',
      orientation: 'White',
    };
    history.replaceState({ [ANALYSIS_IMPORT_KEY]: imported }, '');

    TestBed.configureTestingModule({
      imports: [Analysis],
      providers: [provideRouter([]), { provide: Stockfish, useClass: FakeStockfish }],
    });
    const fixture = TestBed.createComponent(Analysis);
    fixture.detectChanges();
    component = fixture.componentInstance;
  });

  afterEach(() => history.replaceState(null, ''));

  const mainLine = () => {
    const sans: string[] = [];
    for (let n = component.root(); n.children[0]; n = n.children[0]) sans.push(n.children[0].san);
    return sans;
  };

  it('starts at the beginning of the imported game', () => {
    expect(component.currentPly()).toBe(0);
    expect(mainLine()).toEqual(['e4', 'e5', 'Nf3', 'Nc6']);
  });

  it('adds a variation instead of overwriting the game', () => {
    component.stepForward(); // 1. e4
    component.playEngineMove('c7c5'); // 1... c5 instead of e5

    expect(mainLine()).toEqual(['e4', 'e5', 'Nf3', 'Nc6']);
    expect(component.current().san).toBe('c5');
    expect(component.inVariation()).toBe(true);

    const variation = component.moveRows().find((r: any) => r.kind === 'variation');
    expect(variation.tokens.map((t: any) => t.text)).toEqual(['1… c5']);

    // Going back and forward again follows the game, not the variation.
    component.stepBack();
    component.stepForward();
    expect(component.current().san).toBe('e5');
  });

  it('steps into an existing move rather than duplicating it', () => {
    component.playEngineMove('e2e4');
    expect(component.current().san).toBe('e4');
    expect(component.root().children.length).toBe(1);
  });

  it('promotes and deletes variations', () => {
    component.stepForward();
    component.playEngineMove('c7c5');

    component.promoteVariation();
    expect(mainLine()).toEqual(['e4', 'c5']);
    expect(component.inVariation()).toBe(false);

    component.goTo(component.root().children[0].children[1]); // the game's 1... e5
    component.deleteVariation();
    expect(component.root().children[0].children.map((n: any) => n.san)).toEqual(['c5']);
    expect(component.current().san).toBe('e4');
  });
});
