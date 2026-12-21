# Split manifests

Preserve the dataset's official split assignment whenever it is appropriate. A split file references sample IDs and split names; source, original-media, subject, and file-hash keys remain in the validated sample manifest. Run `python -m meetshield_research validate-splits <path>` before use.

The validator defaults to requiring and disjoining source-video IDs, original-media IDs, subject IDs, and exact SHA-256 values across `TRAIN`, `VALIDATION`, and `TEST`. Missing or unavailable required identifiers make the report `INCOMPLETE`. Known derivative links are checked against split assignment. The example is synthetic software-test metadata only and must not be treated as a benchmark split.
