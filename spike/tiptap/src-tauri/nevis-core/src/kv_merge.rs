//! Merge of the settings files two devices change independently (see `merge_kv`).

/// Settings files that two devices change independently are merged instead of letting the newer file win:
/// a review done on a phone must not be lost because the laptop saved its own schedule a minute later.
pub fn merge_kv(path: &str, local: &[u8], remote: &[u8]) -> Option<Vec<u8>> {
    use serde_json::{Map, Value};
    let (a, b): (Value, Value) = (serde_json::from_slice(local).ok()?, serde_json::from_slice(remote).ok()?);
    let (a, b) = (a.as_object()?, b.as_object()?);
    let mut out = Map::new();
    match path {
        // card key -> schedule: the more recently reviewed one wins (older files without `last`: more repetitions, then later due date)
        "kv/srs.json" => {
            let rank = |v: &Value| (v.get("last").and_then(Value::as_i64).unwrap_or(0), v.get("reps").and_then(Value::as_i64).unwrap_or(0), v.get("due").and_then(Value::as_i64).unwrap_or(0));
            for k in a.keys().chain(b.keys()) {
                let v = match (a.get(k), b.get(k)) {
                    (Some(x), Some(y)) => if rank(y) > rank(x) { y } else { x },
                    (Some(x), None) => x,
                    (None, Some(y)) => y,
                    (None, None) => continue,
                };
                out.insert(k.clone(), v.clone());
            }
        }
        // day -> device -> number of reviews: counters only grow, so the larger one per device and day is the truth
        "kv/reviewlog.json" => {
            for day in a.keys().chain(b.keys()) {
                let mut devices = Map::new();
                for side in [a.get(day), b.get(day)].into_iter().flatten().filter_map(Value::as_object) {
                    for (dev, n) in side {
                        let n = n.as_i64().unwrap_or(0);
                        if n > devices.get(dev).and_then(Value::as_i64).unwrap_or(-1) {
                            devices.insert(dev.clone(), Value::from(n));
                        }
                    }
                }
                out.insert(day.clone(), Value::Object(devices));
            }
        }
        _ => return None,
    }
    serde_json::to_vec(&Value::Object(out)).ok()
}

