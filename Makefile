.PHONY: dev build bundle

dev:
	wails dev

build:
	wails build

bundle: build
	@BUNDLE="build/bin/chord-detector.app/Contents/Resources/python"; \
	mkdir -p "$$BUNDLE"; \
	cp -r python/ "$$BUNDLE/"; \
	echo "Bundled python/ -> $$BUNDLE"
