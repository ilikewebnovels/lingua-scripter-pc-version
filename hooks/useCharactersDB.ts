import { useState, useEffect, useCallback, useRef } from 'react';
import { Character } from '../types';

const API_URL = '/api';

export const useCharactersDB = () => {
  const [characterDBs, setCharacterDBs] = useState<Record<string, Character[]>>({});
  const prevCharacterDBsRef = useRef<Record<string, Character[]>>({});
  const timeoutsRef = useRef<Record<string, number>>({});

  // Fetch all character databases on initial load
  useEffect(() => {
    const fetchCharacterDBs = async () => {
      try {
        const response = await fetch(`${API_URL}/characters/all`);
        if (!response.ok) throw new Error('Failed to fetch character databases');
        const data = await response.json();
        setCharacterDBs(data);
        prevCharacterDBsRef.current = data;
      } catch (error) {
        console.error("Failed to load character databases from server", error);
      }
    };
    fetchCharacterDBs();
  }, []);

  // Save a single project's character DB to the server
  const saveCharacterDBToServer = useCallback(async (projectId: string, characterData: Character[]) => {
    try {
      const response = await fetch(`${API_URL}/characters/${projectId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(characterData),
      });
      if (!response.ok) throw new Error('Failed to save character database');
    } catch (error) {
      console.error(`Failed to save character DB for project ${projectId} to server`, error);
    }
  }, []);

  // Debounce save requests on a per-project basis
  const debouncedSave = useCallback((projectId: string, characterData: Character[]) => {
    if (timeoutsRef.current[projectId]) {
      clearTimeout(timeoutsRef.current[projectId]);
    }
    timeoutsRef.current[projectId] = window.setTimeout(() => {
      saveCharacterDBToServer(projectId, characterData);
      delete timeoutsRef.current[projectId];
    }, 500);
  }, [saveCharacterDBToServer]);

  // Effect to detect changes in any character DB and trigger debounced save
  useEffect(() => {
    Object.keys({ ...characterDBs, ...prevCharacterDBsRef.current }).forEach(projectId => {
      if (JSON.stringify(characterDBs[projectId] || []) !== JSON.stringify(prevCharacterDBsRef.current[projectId] || [])) {
        const projectDB = characterDBs[projectId];
        if (projectDB) { // DB exists (wasn't deleted)
          debouncedSave(projectId, projectDB);
        }
      }
    });

    prevCharacterDBsRef.current = characterDBs;
  }, [characterDBs, debouncedSave]);

  const addCharacters = useCallback((projectId: string, characters: Omit<Character, 'id'>[]) => {
    if (!projectId || characters.length === 0) {
      return;
    }
    setCharacterDBs(prev => {
      const projectDB = prev[projectId] || [];
      const newCharacters = characters.filter(charToAdd =>
        !projectDB.some(existingChar => existingChar.name.toLowerCase() === charToAdd.name.toLowerCase())
      ).map(c => ({
        ...c,
        translatedName: c.translatedName || c.name, // Default translated to original if missing from AI
        id: crypto.randomUUID()
      }));

      if (newCharacters.length === 0) {
        return prev;
      }

      const newProjectDB = [...projectDB, ...newCharacters];
      return { ...prev, [projectId]: newProjectDB.sort((a, b) => a.name.localeCompare(b.name)) };
    });
  }, []);

  const removeCharacter = useCallback((projectId: string, id: string) => {
    if (!projectId) return;
    setCharacterDBs(prev => {
      const projectDB = prev[projectId] || [];
      const newProjectDB = projectDB.filter(entry => entry.id !== id);
      return { ...prev, [projectId]: newProjectDB };
    });
  }, []);

  const updateCharacter = useCallback((projectId: string, id: string, updatedCharacter: Character) => {
    if (!projectId || !updatedCharacter.name) return;
    setCharacterDBs(prev => {
      const projectDB = prev[projectId] || [];
      const newProjectDB = projectDB.map(entry =>
        entry.id === id ? updatedCharacter : entry
      );
      return {
        ...prev,
        [projectId]: newProjectDB.sort((a, b) => a.name.localeCompare(b.name))
      };
    });
  }, []);

  return { characterDBs, addCharacters, removeCharacter, updateCharacter };
};
