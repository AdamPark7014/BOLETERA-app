import {
  cleanSubjectName,
  isConfident,
  isVersusTitle,
  matchName,
  searchNamesFor,
} from './name-match';

describe('coincidencia de nombres (un homónimo no entra solo)', () => {
  it('el mismo nombre, sin acentos ni mayúsculas, es exacta', () => {
    expect(matchName('Daniel Boaventura', 'daniel boaventura')).toBe('exacta');
    expect(matchName('Julión Álvarez', 'Julion Alvarez')).toBe('exacta');
    expect(matchName('Mijares', 'MIJARES!')).toBe('exacta');
  });

  it('otro orden, artículo o espacios movidos es alta', () => {
    expect(matchName('Ángeles Azules', 'Los Ángeles Azules')).toBe('alta');
    expect(matchName('Boaventura Daniel', 'Daniel Boaventura')).toBe('alta');
    expect(matchName('Boa Ventura', 'Boaventura')).toBe('alta');
    expect(matchName('Caifanes & Café Tacvba', 'Caifanes y Café Tacvba')).toBe('exacta');
  });

  it('un nombre dentro de otro es duda y no se aplica solo', () => {
    expect(matchName('Mijares', 'Manuel Mijares')).toBe('duda');
    expect(matchName('Carlos Rivera', 'Carlos Rivera Guerra')).toBe('duda');
    expect(isConfident('duda')).toBe(false);
  });

  it('otra persona, otra cosa', () => {
    expect(matchName('Daniel Boaventura', 'Gloria Estefan')).toBe('no');
    expect(matchName('Daniel Boaventura', 'Daniel Santos')).toBe('no');
    expect(matchName('Pumas', 'Pumas Tabasco Futbol Club')).toBe('duda');
    expect(matchName('', 'x')).toBe('no');
  });

  it('quita «(función de prueba)» del nombre que se busca', () => {
    expect(cleanSubjectName('Daniel Boaventura · En Casa Tour (función de prueba)')).toBe(
      'Daniel Boaventura · En Casa Tour'
    );
    expect(cleanSubjectName('Hamlet (Edición 2027)')).toBe('Hamlet (Edición 2027)');
  });

  it('prueba primero el artista, luego el título hasta el separador, luego el título', () => {
    expect(
      searchNamesFor({
        headliner: 'Daniel Boaventura',
        title: 'Daniel Boaventura · En Casa Tour (función de prueba)',
      })
    ).toEqual(['Daniel Boaventura', 'Daniel Boaventura · En Casa Tour']);
    expect(searchNamesFor({ title: 'Pumas vs América: Clásico Capitalino' })).toEqual([
      'Pumas',
      'América',
      'Pumas vs América',
      'Pumas vs América: Clásico Capitalino',
    ]);
  });

  it('un partido se busca por cada equipo, el local primero', () => {
    expect(searchNamesFor({ title: 'Club América vs Pumas UNAM' }).slice(0, 2)).toEqual([
      'Club América',
      'Pumas UNAM',
    ]);
    expect(searchNamesFor({ title: 'Tigres contra Rayados · Clásico Regio' })[0]).toBe('Tigres');
  });

  it('un enfrentamiento («A vs B», «A contra B») se reconoce; un artista o una obra no', () => {
    expect(isVersusTitle('México vs Estados Unidos · Amistoso')).toBe(true);
    expect(isVersusTitle('Club América vs Pumas UNAM')).toBe(true);
    expect(isVersusTitle('Tigres contra Rayados · Clásico Regio')).toBe(true);
    expect(isVersusTitle('Pumas v. América')).toBe(true);
    expect(isVersusTitle('Daniel Boaventura · En Casa Tour')).toBe(false);
    expect(isVersusTitle('Mamma Mia!')).toBe(false);
    // «vs» dentro de otra palabra o solo en el subtítulo no cuenta.
    expect(isVersusTitle('Advs Rock Fest')).toBe(false);
    expect(isVersusTitle('Gran Final · Tigres vs Rayados')).toBe(false);
  });
});
