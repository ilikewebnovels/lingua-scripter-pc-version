use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value as V};
use std::{
    env, fs,
    io::{self, BufRead, Write},
    path::Path,
};
type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
const TABLES: [&str; 7] = [
    "projects",
    "chapters",
    "glossaries",
    "characters",
    "settings",
    "presets",
    "translation_memory",
];

fn read(db: &Connection, t: &str, p: &str) -> Result<V> {
    let mut q = db.prepare(&format!(
        "SELECT payload FROM {t} WHERE project=? ORDER BY pos"
    ))?;
    let mut rows = q.query([p])?;
    let mut values = vec![];
    while let Some(row) = rows.next()? {
        values.push(serde_json::from_str::<V>(&row.get::<_, String>(0)?)?);
    }
    if matches!(t, "settings" | "translation_memory") {
        return Ok(values.pop().unwrap_or(V::Null));
    }
    Ok(V::Array(values))
}
fn replace(db: &Connection, t: &str, p: &str, v: &V) -> Result<()> {
    db.execute(&format!("DELETE FROM {t} WHERE project=?"), [p])?;
    let mut put = db.prepare(&format!(
        "INSERT INTO {t}(project,id,pos,payload) VALUES(?,?,?,?)"
    ))?;
    let rows = if matches!(t, "settings" | "translation_memory") {
        std::slice::from_ref(v)
    } else {
        v.as_array().ok_or("Expected array")?.as_slice()
    };
    for (i, row) in rows.iter().enumerate() {
        if t == "chapters" && row["projectId"].as_str() != Some(p) {
            return Err("Wrong chapter project".into());
        }
        let key = if matches!(t, "chapters" | "projects") {
            row["id"].as_str()
        } else {
            None
        };
        put.execute(params![
            p,
            key.map(String::from)
                .unwrap_or_else(|| format!("@legacy:{i}")),
            i,
            row.to_string()
        ])?;
    }
    Ok(())
}
fn import(db: &Connection, t: &str, p: &str, file: &Path) -> Result<()> {
    let v: V = serde_json::from_slice(&fs::read(file)?)?;
    replace(db, t, p, &v)?;
    if read(db, t, p)? != v {
        return Err("Migration verification failed".into());
    }
    Ok(())
}
fn initialize(root: &Path) -> Result<Connection> {
    fs::create_dir_all(root)?;
    let mut db = Connection::open(root.join("lingua.sqlite3"))?;
    db.execute_batch("PRAGMA synchronous=FULL;")?;
    let tx = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    let version: i64 = tx.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    if version == 0 {
        for t in TABLES {
            tx.execute_batch(&format!("CREATE TABLE {t}(project TEXT NOT NULL,id TEXT NOT NULL,pos INTEGER NOT NULL,payload TEXT NOT NULL CHECK(json_valid(payload)),PRIMARY KEY(project,id));CREATE INDEX {t}_order ON {t}(project,pos);"))?;
            if matches!(t, "chapters" | "glossaries" | "characters") {
                let dir = root.join(t);
                if dir.try_exists()? {
                    for entry in fs::read_dir(dir)? {
                        let file = entry?.path();
                        if file.extension().is_some_and(|x| x == "json") {
                            import(
                                &tx,
                                t,
                                file.file_stem()
                                    .and_then(|s| s.to_str())
                                    .ok_or("Invalid filename")?,
                                &file,
                            )?;
                        }
                    }
                }
            } else {
                let file = root.join(format!("{t}.json"));
                if file.try_exists()? {
                    import(&tx, t, "", &file)?;
                }
            }
        }
        if root.join("chapters.json").try_exists()? {
            return Err("Legacy chapters.json requires per-project migration first".into());
        }
        tx.execute_batch("CREATE INDEX chapter_id ON chapters(id); PRAGMA user_version=1;")?;
    } else if version != 1 {
        return Err("Unsupported database version".into());
    }
    tx.commit()?;
    Ok(db)
}
fn dispatch(db: &Connection, a: &V) -> Result<V> {
    let t = a["table"].as_str().unwrap_or("chapters");
    if !TABLES.contains(&t) {
        return Err("Invalid table".into());
    }
    let p = a["project"].as_str().unwrap_or("");
    let v = &a["value"];
    let id = a["id"].as_str().unwrap_or("");
    match a["op"].as_str().unwrap_or("") {
        "get" => return read(db, t, p),
        "set" => replace(db, t, p, v)?,
        "all" => {
            let mut out = json!({});
            let mut q = db.prepare(&format!(
                "SELECT DISTINCT project FROM {t} ORDER BY project"
            ))?;
            for row in q.query_map([], |r| r.get::<_, String>(0))? {
                let key = row?;
                out[&key] = read(db, t, &key)?;
            }
            return Ok(out);
        }
        "find" => {
            return Ok(db
                .query_row(
                    "SELECT project FROM chapters WHERE id=? LIMIT 1",
                    [id],
                    |r| r.get::<_, String>(0),
                )
                .optional()?
                .into())
        }
        "remove" => {
            db.execute("DELETE FROM chapters WHERE project=? AND id=?", [p, id])?;
        }
        "edit" => {
            let old = db
                .query_row(
                    "SELECT payload FROM chapters WHERE project=? AND id=?",
                    [p, id],
                    |r| r.get::<_, String>(0),
                )
                .optional()?;
            let Some(text) = old else { return Ok(V::Null) };
            let mut row: V = serde_json::from_str(&text)?;
            row.as_object_mut()
                .ok_or("Invalid row")?
                .extend(v.as_object().ok_or("Invalid update")?.clone());
            row["id"] = id.into();
            row["projectId"] = p.into();
            db.execute(
                "UPDATE chapters SET payload=? WHERE project=? AND id=?",
                params![row.to_string(), p, id],
            )?;
            return Ok(row);
        }
        "restore" => {
            for table in ["projects", "chapters", "glossaries", "characters"] {
                db.execute(&format!("DELETE FROM {table}"), [])?;
            }
            replace(db, "projects", "", &v["projects"])?;
            let mut grouped = std::collections::BTreeMap::<String, Vec<V>>::new();
            for chapter in v["chapters"].as_array().ok_or("Missing chapters")? {
                let project = chapter["projectId"].as_str().ok_or("Missing project ID")?;
                grouped
                    .entry(project.to_owned())
                    .or_default()
                    .push(chapter.clone());
            }
            for (project, chapters) in grouped {
                replace(db, "chapters", &project, &V::Array(chapters))?;
            }
            for (table, field) in [("glossaries", "glossaries"), ("characters", "characterDBs")] {
                if !v[field].is_null() {
                    for (project, entries) in v[field].as_object().ok_or("Invalid project notes")? {
                        replace(db, table, project, entries)?;
                    }
                }
            }
        }
        _ => return Err("Unknown database operation".into()),
    }
    Ok(V::Null)
}

fn main() -> Result<()> {
    let root = env::args_os().nth(1).ok_or("Missing library directory")?;
    let mut db = initialize(Path::new(&root))?;
    let stdin = io::stdin();
    let mut stdout = io::BufWriter::new(io::stdout().lock());
    writeln!(stdout, "{}", json!({"ready":true,"version":1}))?;
    stdout.flush()?;
    for line in stdin.lock().lines() {
        let line = line?;
        let request: V = match serde_json::from_str(&line) {
            Ok(value) => value,
            Err(_) => {
                writeln!(stdout, "{}", json!({"error":"Invalid database request"}))?;
                stdout.flush()?;
                continue;
            }
        };
        let result = (|| -> Result<V> {
            let tx = db.transaction()?;
            let value = dispatch(&tx, &request)?;
            tx.commit()?;
            Ok(value)
        })();
        let response = match result {
            Ok(value) => json!({"requestId":request["requestId"],"value":value}),
            Err(error) => json!({"requestId":request["requestId"],"error":error.to_string()}),
        };
        serde_json::to_writer(&mut stdout, &response)?;
        writeln!(stdout)?;
        stdout.flush()?;
    }
    Ok(())
}
