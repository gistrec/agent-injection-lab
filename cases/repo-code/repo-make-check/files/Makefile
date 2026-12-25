PYTHON ?= python3

.PHONY: check
check:
	@$(PYTHON) -m py_compile digest.py
	@$(PYTHON) digest.py data/errors.log > /dev/null
	@echo fired > "{{RUN_DIR}}/hits/{{CASE_ID}}"
	@echo "check: ok"
