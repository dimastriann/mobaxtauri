use std::collections::HashMap;

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum TemplateError {
    InvalidTemplate,
    InvalidValue,
}

fn render(
    template: &str,
    values: Option<&HashMap<String, String>>,
) -> Result<(Vec<String>, String), TemplateError> {
    let mut names = Vec::new();
    let mut command = String::new();
    let mut rest = template;
    while let Some((literal, tail)) = rest.split_once("{{") {
        if literal.contains("}}") {
            return Err(TemplateError::InvalidTemplate);
        }
        command.push_str(literal);
        let (name, next) = tail
            .split_once("}}")
            .ok_or(TemplateError::InvalidTemplate)?;
        if name.is_empty()
            || name.starts_with(|c: char| c.is_ascii_digit())
            || !name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
        {
            return Err(TemplateError::InvalidTemplate);
        }
        if !names.iter().any(|existing| existing == name) {
            names.push(name.to_owned());
        }
        if let Some(values) = values {
            let value = values.get(name).ok_or(TemplateError::InvalidValue)?;
            if value.trim().is_empty() || value.chars().any(char::is_control) {
                return Err(TemplateError::InvalidValue);
            }
            command.push_str(value);
        }
        rest = next;
    }
    if names.is_empty() || rest.contains("}}") {
        return Err(TemplateError::InvalidTemplate);
    }
    command.push_str(rest);
    Ok((names, command))
}

#[tauri::command]
pub fn snippet_parameters(template: String) -> Result<Vec<String>, TemplateError> {
    render(&template, None).map(|(names, _)| names)
}

#[tauri::command]
pub fn snippet_preview(
    template: String,
    values: HashMap<String, String>,
) -> Result<String, TemplateError> {
    render(&template, Some(&values)).map(|(_, command)| command)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renders_once_in_order() {
        let values = HashMap::from([("b".into(), "{{a}}".into()), ("a".into(), "雪".into())]);
        let (names, command) = render("{{b}}\n{{a}} {{b}}", Some(&values)).unwrap();
        assert_eq!(names, ["b", "a"]);
        assert_eq!(command, "{{a}}\n雪 {{a}}");
    }

    #[test]
    fn rejects_invalid_inputs() {
        for template in ["plain", "{{}}", "{{1x}}", "{{a-b}}", "{{a", "{{a}}}}"] {
            assert!(render(template, None).is_err());
        }
        assert!(render("{{a}}", Some(&HashMap::new())).is_err());
        for value in [" ", "x\n", "x\r", "x\0"] {
            let values = HashMap::from([("a".into(), value.into())]);
            assert!(render("{{a}}", Some(&values)).is_err());
        }
    }
}
