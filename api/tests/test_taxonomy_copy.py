"""api/taxonomy/taxonomy.json is a copy for deployments that ship only api/; it must not drift."""

from app.taxonomy import API_TAXONOMY_PATH, REPO_TAXONOMY_PATH


def test_api_taxonomy_copy_matches_repo_root():
    assert API_TAXONOMY_PATH.read_bytes() == REPO_TAXONOMY_PATH.read_bytes(), (
        "api/taxonomy/taxonomy.json differs from taxonomy/taxonomy.json; "
        "run: cp taxonomy/taxonomy.json api/taxonomy/taxonomy.json"
    )
